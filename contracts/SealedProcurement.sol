// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint32, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title FHE sealed-bid procurement (reverse auction, lowest price wins)
/// @author fhe-sealed-procurement (graduation project)
/// @notice Bid prices stay encrypted forever for losers; only the winning
///         bidder index and winning price are ever revealed, via KMS threshold
///         decryption verified on-chain (self-relay flow, fhevm v0.11).
///         The buyer escrows the full budget at notice time, so a winning
///         supplier needs no trust in the buyer to get paid after inspection.
///
/// Prices, budget and floor are uint64 amounts in GWEI (ADR-019); deposits and
/// all ETH movements are wei. Post-tally deadlines are RELATIVE windows
/// anchored to the previous step (ADR-017), so late reveals can never shrink
/// the contracting or inspection period. Deadline boundaries follow the strict
/// convention of ADR-009 throughout: allowed while now < deadline, the
/// countermeasure activates at now >= deadline.
///
/// Design references (Korean): docs/spec.md, docs/data-model.md, docs/decisions/ADR-004..019.
contract SealedProcurement is ZamaEthereumConfig {
    // ---- errors ----
    error NotOpen();
    error BiddingClosed();
    error BiddingNotClosed();
    error WrongDeposit();
    error WrongEscrow();
    error AlreadyBid();
    error TooManyBids();
    error PartyCannotBid();
    error WrongPhase();
    error BadWinnerIndex();
    error NotWinner();
    error NotInspector();
    error WrongBond();
    error ContractingClosed();
    error InspectionClosed();
    error ForfeitNotAvailable();
    error TooEarlyToAbort();
    error NothingToWithdraw();
    error EthTransferFailed();
    error BadParams();

    /// @notice Hard cap on submissions (ADR-011): the tally's sequential HCU
    ///         depth (226k/bid) hits the 5M/tx limit at 23 bids; 20 leaves a
    ///         safety margin. Chunked finalize is the deferred alternative.
    uint256 public constant MAX_BIDS = 20;
    /// @notice Basis-point denominator for performanceBondRate.
    uint256 public constant RATE_DENOMINATOR = 10_000;
    /// @notice Wei per price unit: uint64 prices/budget are gwei (ADR-019).
    uint256 public constant PRICE_UNIT = 1 gwei;

    // ---- notice parameters: fixed at deployment (spec §4: immutable after notice) ----
    /// @notice Procuring entity (deployer of the notice); escrows the budget at notice (ADR-013).
    address public immutable buyer;
    /// @notice 2-of-3 third inspection signer (ADR-005).
    address public immutable arbiter;
    /// @notice Budget ceiling in gwei, plaintext by procurement convention.
    uint64 public immutable maxBudget;
    /// @notice Anti-dumping lower bound in gwei; 0 disables the check (ADR-008).
    uint64 public immutable floorPrice;
    /// @notice Submission allowed while now < bidDeadline; tally from now >= bidDeadline (ADR-009).
    uint256 public immutable bidDeadline;
    /// @notice Bid deposit in wei, equal for all bidders so it leaks nothing about prices (ADR-004).
    uint256 public immutable fixedDeposit;
    /// @notice Performance bond rate in basis points; bond is floored at fixedDeposit (ADR-012/018).
    uint256 public immutable performanceBondRate;
    /// @notice abortReveal becomes available at finalizedAt + revealTimeout (ADR-014/017).
    uint256 public immutable revealTimeout;
    /// @notice Winner must post the bond before revealedAt + contractingWindow (ADR-017).
    uint256 public immutable contractingWindow;
    /// @notice Inspection must pass before contractedAt + deliveryWindow (ADR-015/017).
    uint256 public immutable deliveryWindow;

    // ---- state machine (re-entrancy / replay guard) ----
    // Closed is reserved for chunked finalize, the deferred alternative to MAX_BIDS (ADR-011).
    enum Phase {
        Open,
        Closed,
        RevealPending,
        Revealed,
        Contracted,
        Inspected,
        Settled,
        Failed
    }
    /// @notice Current lifecycle phase.
    Phase public phase;
    /// @notice Timestamp of finalize(); anchors the reveal timeout (ADR-017).
    uint256 public finalizedAt;
    /// @notice Timestamp of reveal(); anchors the contracting window (ADR-017).
    uint256 public revealedAt;
    /// @notice Timestamp of depositPerformanceBond(); anchors the delivery window (ADR-017).
    uint256 public contractedAt;

    // ---- bids ----
    struct Bid {
        address bidder;
        euint64 price; // ciphertext handle, FHE.allowThis'd at submit
        ebool valid; // le(price, maxBudget) [and ge(price, floorPrice)]
        bytes32 proposalHash; // keccak256 of the ORIGINAL pdf bytes (ADR-003)
        string proposalCID; // IPFS CID of the AES-encrypted pdf
    }
    /// @notice All submitted bids; validity is encrypted and never disclosed.
    Bid[] public bids;
    /// @notice One bid per address (ADR-002).
    mapping(address bidder => bool submitted) public hasBid;

    // ---- tally (ciphertext -> plaintext after reveal) ----
    uint32 internal constant IDX_SENTINEL = type(uint32).max; // no valid bid
    euint64 private _bestPrice; // running minimum
    euint32 private _bestIdx; // winner as encrypted index (ADR-007)
    /// @notice Winning bidder, set by reveal().
    address public winner;
    /// @notice Winning price in gwei, set by reveal().
    uint64 public winningPrice;

    // ---- execution escrow ----
    enum Vote {
        None,
        Approve,
        Reject
    }
    /// @notice Latest inspection vote per signer; revocable until the delivery window ends (ADR-015).
    mapping(address signer => Vote vote) public inspectionVotes;

    // ---- refunds (pull pattern only) ----
    /// @notice Refunds claimable via withdraw() (pull pattern only).
    mapping(address account => uint256 amount) public pendingReturns;

    /// @notice A bid was accepted (its price and validity stay encrypted).
    /// @param bidder Bidder address (public by design, spec §3).
    /// @param proposalHash keccak256 of the original proposal pdf.
    /// @param proposalCID IPFS CID of the AES-encrypted proposal.
    event BidSubmitted(address indexed bidder, bytes32 proposalHash, string proposalCID);
    /// @notice Tally done; pass these handles to relayer publicDecrypt in this exact order.
    /// @param priceHandle Handle of the encrypted winning price.
    /// @param idxHandle Handle of the encrypted winning bid index.
    /// @param bidCount Number of submitted bids.
    event RevealReady(bytes32 priceHandle, bytes32 idxHandle, uint256 bidCount);
    /// @notice Winner and price verified on-chain against KMS signatures.
    /// @param winner Winning bidder.
    /// @param winningPrice Winning (lowest valid) price in gwei.
    event Revealed(address indexed winner, uint64 winningPrice);
    /// @notice Failed tender: no bid, or every bid was invalid.
    event NoValidBid();
    /// @notice Reveal window expired without a valid proof; everyone refunded (ADR-014).
    event RevealAborted();
    /// @notice Winner posted the performance bond (bid deposit converted, ADR-012/018).
    /// @param winner Winning bidder.
    /// @param amount Total bond escrowed, in wei.
    event PerformanceBondDeposited(address indexed winner, uint256 amount);
    /// @notice An inspection vote was recorded (revocable until the window ends).
    /// @param signer buyer, winner or arbiter.
    /// @param approve The vote.
    event InspectionSigned(address indexed signer, bool approve);
    /// @notice Inspection passed; payment and bond credited to the winner.
    /// @param winner Winning bidder.
    /// @param payment Contract payment in wei.
    event Settled(address indexed winner, uint256 payment);
    /// @notice Contract failed; the penalty was credited to the buyer.
    /// @param winner Defaulting winner.
    /// @param penalty Forfeited amount in wei (bond, or unconverted bid deposit).
    event Forfeited(address indexed winner, uint256 penalty);
    /// @notice A pending refund was pulled.
    /// @param to Recipient.
    /// @param amount Amount withdrawn in wei.
    event RefundWithdrawn(address indexed to, uint256 amount);

    constructor(
        address arbiter_,
        uint64 maxBudget_,
        uint64 floorPrice_,
        uint256 bidDeadline_,
        uint256 fixedDeposit_,
        uint256 performanceBondRate_,
        uint256 revealTimeout_,
        uint256 contractingWindow_,
        uint256 deliveryWindow_
    ) payable {
        if (arbiter_ == address(0) || arbiter_ == msg.sender || bidDeadline_ <= block.timestamp) revert BadParams();
        if (maxBudget_ == 0 || floorPrice_ > maxBudget_ || fixedDeposit_ == 0) revert BadParams();
        if (performanceBondRate_ > RATE_DENOMINATOR) revert BadParams();
        if (revealTimeout_ == 0 || contractingWindow_ == 0 || deliveryWindow_ == 0) revert BadParams();
        if (msg.value != uint256(maxBudget_) * PRICE_UNIT) revert WrongEscrow(); // full budget escrowed (ADR-013)
        buyer = msg.sender;
        arbiter = arbiter_;
        maxBudget = maxBudget_;
        floorPrice = floorPrice_;
        bidDeadline = bidDeadline_;
        fixedDeposit = fixedDeposit_;
        performanceBondRate = performanceBondRate_;
        revealTimeout = revealTimeout_;
        contractingWindow = contractingWindow_;
        deliveryWindow = deliveryWindow_;
    }

    /// @notice Number of submitted bids (valid or not — validity is never disclosed).
    function bidCount() external view returns (uint256) {
        return bids.length;
    }

    /// @notice Required performance bond in wei: winningPrice x rate, floored at
    ///         fixedDeposit so abandoning after contracting never costs less
    ///         than never contracting (ADR-018). Meaningful once Revealed.
    function performanceBond() public view returns (uint256) {
        uint256 rateBond = (_toWei(winningPrice) * performanceBondRate) / RATE_DENOMINATOR;
        return rateBond > fixedDeposit ? rateBond : fixedDeposit;
    }

    /// @notice Handles to pass to relayer publicDecrypt, in the exact order
    ///         bound into the decryption proof: [price, index].
    /// @return priceHandle Handle of the encrypted winning price.
    /// @return idxHandle Handle of the encrypted winning bid index.
    function revealHandles() external view returns (bytes32 priceHandle, bytes32 idxHandle) {
        return (FHE.toBytes32(_bestPrice), FHE.toBytes32(_bestIdx));
    }

    // ── phase 1: bid submission ──
    /// @notice Submit an encrypted bid with the fixed deposit and proposal references.
    /// @param encPrice External handle of the encrypted bid price in gwei (relayer SDK).
    /// @param inputProof Coprocessor attestation for the encrypted input.
    /// @param proposalHash keccak256 of the original proposal pdf bytes.
    /// @param proposalCID IPFS CID of the AES-encrypted proposal pdf.
    function submitBid(
        externalEuint64 encPrice,
        bytes calldata inputProof,
        bytes32 proposalHash,
        string calldata proposalCID
    ) external payable {
        if (phase != Phase.Open) revert NotOpen();
        if (block.timestamp >= bidDeadline) revert BiddingClosed(); // strict boundary (ADR-009)
        if (msg.value != fixedDeposit) revert WrongDeposit();
        if (hasBid[msg.sender]) revert AlreadyBid();
        if (bids.length >= MAX_BIDS) revert TooManyBids(); // keeps finalize under the HCU depth limit (ADR-011)
        // buyer/arbiter bidding would let one address hold two of the three inspection votes
        if (msg.sender == buyer || msg.sender == arbiter) revert PartyCannotBid();

        euint64 price = FHE.fromExternal(encPrice, inputProof);
        ebool valid = FHE.le(price, maxBudget); // scalar overload
        if (floorPrice > 0) {
            // plaintext branch is fine: floorPrice is public (ADR-008)
            valid = FHE.and(valid, FHE.ge(price, floorPrice));
        }

        // persistent ACL grants: transient permission dies with this tx,
        // finalize() would revert with SenderNotAllowed without these
        FHE.allowThis(price);
        FHE.allowThis(valid);

        bids.push(Bid(msg.sender, price, valid, proposalHash, proposalCID));
        hasBid[msg.sender] = true;
        emit BidSubmitted(msg.sender, proposalHash, proposalCID);
    }

    // ── phase 2: tally (encrypted running minimum) ──
    /// @notice Tally all bids as an encrypted running minimum and mark the two
    ///         result handles publicly decryptable.
    /// @dev Single-transaction O(n) loop, safe under the HCU depth limit
    ///      because submissions are capped at MAX_BIDS (ADR-011).
    function finalize() external {
        if (phase != Phase.Open) revert WrongPhase();
        if (block.timestamp < bidDeadline) revert BiddingNotClosed();

        uint256 n = bids.length;
        if (n == 0) {
            _failTender();
            emit NoValidBid();
            return;
        }

        euint64 best = FHE.asEuint64(type(uint64).max);
        euint32 bestIdx = FHE.asEuint32(IDX_SENTINEL);
        for (uint256 i = 0; i < n; ++i) {
            // strict lt: on ties the earlier bid keeps the running minimum (spec §4)
            ebool better = FHE.and(bids[i].valid, FHE.lt(bids[i].price, best));
            best = FHE.select(better, bids[i].price, best);
            bestIdx = FHE.select(better, FHE.asEuint32(uint32(i)), bestIdx);
        }
        _bestPrice = best;
        _bestIdx = bestIdx;

        // irreversible — only ever called on these two final handles
        FHE.makePubliclyDecryptable(_bestPrice);
        FHE.makePubliclyDecryptable(_bestIdx);

        phase = Phase.RevealPending;
        finalizedAt = block.timestamp; // anchors the reveal timeout (ADR-017)
        emit RevealReady(FHE.toBytes32(_bestPrice), FHE.toBytes32(_bestIdx), n);
    }

    // ── phase 2b: reveal (self-relay, permissionless) ──
    /// @notice Anyone may submit the KMS-decrypted result. The proof is bound
    ///         to the handle order [price, index] and to this ABI encoding.
    /// @param clearPrice Decrypted winning price in gwei (uint64.max sentinel on failed tender).
    /// @param clearIdx Decrypted winning bid index (uint32.max sentinel on failed tender).
    /// @param decryptionProof KMS public decryption proof from relayer publicDecrypt.
    function reveal(uint64 clearPrice, uint32 clearIdx, bytes calldata decryptionProof) external {
        if (phase != Phase.RevealPending) revert WrongPhase(); // one-shot: replay protection

        bytes32[] memory handles = new bytes32[](2);
        handles[0] = FHE.toBytes32(_bestPrice);
        handles[1] = FHE.toBytes32(_bestIdx);
        // reverts with InvalidKMSSignatures unless >= threshold registered KMS signers signed
        FHE.checkSignatures(handles, abi.encode(clearPrice, clearIdx), decryptionProof);

        uint256 n = bids.length;
        if (clearIdx == IDX_SENTINEL) {
            // failed tender: every bid exceeded the budget (known structural leak, threat-model §1)
            _failTender();
            emit NoValidBid();
            return;
        }

        if (clearIdx >= n) revert BadWinnerIndex(); // unreachable if proof is honest; defense in depth
        winner = bids[clearIdx].bidder;
        winningPrice = clearPrice;
        phase = Phase.Revealed;
        revealedAt = block.timestamp; // anchors the contracting window (ADR-017)

        // losers refunded; the winner's deposit stays escrowed for conversion
        // into the performance bond (ADR-012)
        for (uint256 i = 0; i < n; ++i) {
            if (i != clearIdx) {
                pendingReturns[bids[i].bidder] += fixedDeposit;
            }
        }
        // buyer keeps only the winning price escrowed; the surplus returns (ADR-013)
        pendingReturns[buyer] += _toWei(maxBudget - clearPrice);
        emit Revealed(winner, clearPrice);
    }

    // ── phase 2c: reveal escape hatch (ADR-014/017) ──
    /// @notice If no valid decryption proof lands within revealTimeout after
    ///         finalize (e.g. relayer/KMS outage), anyone can abort: failed
    ///         tender, every deposit and the full buyer escrow refunded.
    ///         Anchored to finalizedAt so delaying finalize gains nothing.
    function abortReveal() external {
        if (phase != Phase.RevealPending) revert WrongPhase();
        if (block.timestamp < finalizedAt + revealTimeout) revert TooEarlyToAbort();
        _failTender();
        emit RevealAborted();
    }

    // ── phase 3: contracting (ADR-012/017/018) ──
    /// @notice Winner escrows the performance bond within the contracting
    ///         window; the bid deposit is converted into it and only the
    ///         difference is paid in (the bond is never below the deposit).
    ///         Off-chain custom: deliver the proposal AES key alongside (ADR-016).
    function depositPerformanceBond() external payable {
        if (phase != Phase.Revealed) revert WrongPhase();
        if (msg.sender != winner) revert NotWinner();
        if (block.timestamp >= revealedAt + contractingWindow) revert ContractingClosed(); // forfeit opens instead

        uint256 required = performanceBond();
        if (msg.value != required - fixedDeposit) revert WrongBond(); // deposit conversion (ADR-012)
        phase = Phase.Contracted;
        contractedAt = block.timestamp; // anchors the delivery window (ADR-017)
        emit PerformanceBondDeposited(winner, required);
    }

    // ── phase 4: inspection (2-of-3, ADR-005/015) ──
    /// @notice Record an inspection vote. Votes are revocable until the delivery
    ///         window ends; two approvals pass the inspection.
    /// @param approve True to approve delivery, false to reject.
    function submitInspection(bool approve) external {
        if (phase != Phase.Contracted) revert WrongPhase();
        if (block.timestamp >= contractedAt + deliveryWindow) revert InspectionClosed();
        if (msg.sender != buyer && msg.sender != winner && msg.sender != arbiter) revert NotInspector();

        inspectionVotes[msg.sender] = approve ? Vote.Approve : Vote.Reject;
        emit InspectionSigned(msg.sender, approve);

        if (approve && _voteCount(Vote.Approve) >= 2) {
            phase = Phase.Inspected;
        }
    }

    // ── phase 5: settlement ──
    /// @notice After inspection passes, credit payment plus bond to the winner.
    function settle() external {
        if (phase != Phase.Inspected) revert WrongPhase();
        phase = Phase.Settled;
        pendingReturns[winner] += _toWei(winningPrice) + performanceBond();
        emit Settled(winner, _toWei(winningPrice));
    }

    /// @notice Contract failure paths (ADR-015/017):
    ///         - Contracted: two standing rejections (early), or the delivery
    ///           window ended without two approvals -> bond forfeited to the
    ///           buyer, payment returned.
    ///         - Revealed: winner never posted the bond within the contracting
    ///           window -> the winner's unconverted bid deposit is forfeited.
    function forfeit() external {
        uint256 penalty;
        if (phase == Phase.Contracted) {
            if (block.timestamp < contractedAt + deliveryWindow && _voteCount(Vote.Reject) < 2) {
                revert ForfeitNotAvailable();
            }
            penalty = performanceBond();
        } else if (phase == Phase.Revealed) {
            if (block.timestamp < revealedAt + contractingWindow) revert ForfeitNotAvailable();
            penalty = fixedDeposit;
        } else {
            revert WrongPhase();
        }
        phase = Phase.Failed;
        pendingReturns[buyer] += _toWei(winningPrice) + penalty;
        emit Forfeited(winner, penalty);
    }

    // ── refunds ──
    /// @notice Pull any pending refund or payout.
    function withdraw() external {
        uint256 amount = pendingReturns[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        pendingReturns[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert EthTransferFailed();
        emit RefundWithdrawn(msg.sender, amount);
    }

    /// @dev Terminal failed-tender accounting, shared by every abort path:
    ///      all bid deposits and the full buyer escrow become claimable.
    function _failTender() private {
        phase = Phase.Failed;
        uint256 n = bids.length;
        for (uint256 i = 0; i < n; ++i) {
            pendingReturns[bids[i].bidder] += fixedDeposit;
        }
        pendingReturns[buyer] += _toWei(maxBudget);
    }

    function _voteCount(Vote v) private view returns (uint256 c) {
        if (inspectionVotes[buyer] == v) ++c;
        if (inspectionVotes[winner] == v) ++c;
        if (inspectionVotes[arbiter] == v) ++c;
    }

    function _toWei(uint64 gweiAmount) private pure returns (uint256) {
        return uint256(gweiAmount) * PRICE_UNIT;
    }
}
