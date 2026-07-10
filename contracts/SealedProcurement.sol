// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint32, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title FHE sealed-bid procurement (reverse auction, lowest price wins)
/// @author fhe-sealed-procurement (graduation project)
/// @notice Bid prices stay encrypted forever for losers; only the winning
///         bidder index and winning price are ever revealed, via KMS threshold
///         decryption verified on-chain (self-relay flow, fhevm v0.11).
///
/// Design references (Korean): docs/spec.md, docs/data-model.md, docs/decisions/ADR-004..010.
/// Phases 5+ of the lifecycle (performance bond, 2-of-3 inspection, settlement)
/// are intentionally absent until open questions #8-#11 are decided.
contract SealedProcurement is ZamaEthereumConfig {
    // ---- errors ----
    error NotOpen();
    error BiddingClosed();
    error BiddingNotClosed();
    error WrongDeposit();
    error AlreadyBid();
    error TooManyBids();
    error WrongPhase();
    error BadWinnerIndex();
    error NothingToWithdraw();
    error EthTransferFailed();
    error BadParams();

    /// @notice Hard cap on submissions (ADR-011): the tally's sequential HCU
    ///         depth (226k/bid) hits the 5M/tx limit at 23 bids; 20 leaves a
    ///         safety margin. Chunked finalize is the deferred alternative.
    uint256 public constant MAX_BIDS = 20;

    // ---- notice parameters: fixed at deployment (spec §4: immutable after notice) ----
    /// @notice Procuring entity (deployer of the notice).
    address public immutable buyer;
    /// @notice 2-of-3 third inspection signer (ADR-005), used from phase 5.
    address public immutable arbiter;
    /// @notice Budget ceiling, plaintext by procurement convention.
    uint64 public immutable maxBudget;
    /// @notice Anti-dumping lower bound; 0 disables the check (ADR-008).
    uint64 public immutable floorPrice;
    /// @notice Submission allowed while now < bidDeadline; tally from now >= bidDeadline (ADR-009).
    uint256 public immutable bidDeadline;
    /// @notice Performance window end; used from phase 5 (ADR-006).
    uint256 public immutable deliveryDeadline;
    /// @notice Bid deposit, equal for all bidders so it leaks nothing about prices (ADR-004).
    uint256 public immutable fixedDeposit;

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
    /// @notice Winning price, set by reveal().
    uint64 public winningPrice;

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
    /// @param winningPrice Winning (lowest valid) price.
    event Revealed(address indexed winner, uint64 winningPrice);
    /// @notice Failed tender: no bid, or every bid was invalid.
    event NoValidBid();
    /// @notice A pending refund was pulled.
    /// @param to Recipient.
    /// @param amount Amount withdrawn.
    event RefundWithdrawn(address indexed to, uint256 amount);

    constructor(
        address arbiter_,
        uint64 maxBudget_,
        uint64 floorPrice_,
        uint256 bidDeadline_,
        uint256 deliveryDeadline_,
        uint256 fixedDeposit_
    ) {
        if (
            bidDeadline_ <= block.timestamp ||
            deliveryDeadline_ <= bidDeadline_ ||
            maxBudget_ == 0 ||
            floorPrice_ > maxBudget_
        ) revert BadParams();
        buyer = msg.sender;
        arbiter = arbiter_;
        maxBudget = maxBudget_;
        floorPrice = floorPrice_;
        bidDeadline = bidDeadline_;
        deliveryDeadline = deliveryDeadline_;
        fixedDeposit = fixedDeposit_;
    }

    /// @notice Number of submitted bids (valid or not — validity is never disclosed).
    function bidCount() external view returns (uint256) {
        return bids.length;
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
    /// @param encPrice External handle of the encrypted bid price (relayer SDK).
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
            phase = Phase.Failed;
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
        emit RevealReady(FHE.toBytes32(_bestPrice), FHE.toBytes32(_bestIdx), n);
    }

    // ── phase 2b: reveal (self-relay, permissionless) ──
    /// @notice Anyone may submit the KMS-decrypted result. The proof is bound
    ///         to the handle order [price, index] and to this ABI encoding.
    /// @param clearPrice Decrypted winning price (uint64.max sentinel on failed tender).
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
            phase = Phase.Failed;
            for (uint256 i = 0; i < n; ++i) {
                pendingReturns[bids[i].bidder] += fixedDeposit;
            }
            emit NoValidBid();
            return;
        }

        if (clearIdx >= n) revert BadWinnerIndex(); // unreachable if proof is honest; defense in depth
        winner = bids[clearIdx].bidder;
        winningPrice = clearPrice;
        phase = Phase.Revealed;

        // losers refunded; the winner's deposit stays escrowed until the
        // performance-bond rules land (open questions #8/#10)
        for (uint256 i = 0; i < n; ++i) {
            if (i != clearIdx) {
                pendingReturns[bids[i].bidder] += fixedDeposit;
            }
        }
        emit Revealed(winner, clearPrice);
    }

    // ── refunds ──
    /// @notice Pull any pending refund (losing/failed-tender deposits).
    function withdraw() external {
        uint256 amount = pendingReturns[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        pendingReturns[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert EthTransferFailed();
        emit RefundWithdrawn(msg.sender, amount);
    }
}
