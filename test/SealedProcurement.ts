import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm, network } from "hardhat";

import { fetchDecryptedTally } from "../client/reveal";
import { SealedProcurement, SealedProcurement__factory } from "../types";

type Signers = {
  buyer: HardhatEthersSigner;
  arbiter: HardhatEthersSigner;
  bidders: HardhatEthersSigner[];
};

const GWEI = 1_000_000_000n; // prices are uint64 gwei (ADR-019)
const MAX_BUDGET = 10_000n; // gwei
const ESCROW = MAX_BUDGET * GWEI; // wei escrowed at notice (ADR-013)
const DEPOSIT = ethers.parseEther("0.5");
const BOND_RATE = 1_000n; // 10% in basis points
const BID_WINDOW = 3600;
const REVEAL_TIMEOUT = 3600;
const CONTRACTING_WINDOW = 3600;
const DELIVERY_WINDOW = 3600;
const IDX_SENTINEL = 4294967295n; // type(uint32).max
const PRICE_SENTINEL = 18446744073709551615n; // type(uint64).max

/** SealedProcurement constructor args as a mutable tuple (lets invalid-param tests swap one slot type-safely). */
type CtorArgs = [string, bigint, bigint, number, bigint, bigint, number, number, number];

/** The fhEVM InputVerifier rejects a (contract, user) binding mismatch with this custom error. */
const inputVerifierErrors = new ethers.Contract(ethers.ZeroAddress, ["error InvalidSigner(address signer)"]);

describe("SealedProcurement", function () {
  let signers: Signers;
  let contract: SealedProcurement;
  let contractAddress: string;
  let bidDeadline: number;

  before(async function () {
    const all = await ethers.getSigners();
    signers = { buyer: all[0], arbiter: all[1], bidders: all.slice(2, 13) };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("This hardhat test suite can only run in mock mode");
      this.skip();
    }
    await deploy();
  });

  async function deploy(opts: { floorPrice?: bigint; deposit?: bigint; rate?: bigint } = {}) {
    const { floorPrice = 0n, deposit = DEPOSIT, rate = BOND_RATE } = opts;
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    bidDeadline = now + BID_WINDOW;
    const factory = (await ethers.getContractFactory("SealedProcurement")) as SealedProcurement__factory;
    contract = (await factory
      .connect(signers.buyer)
      .deploy(
        signers.arbiter.address,
        MAX_BUDGET,
        floorPrice,
        bidDeadline,
        deposit,
        rate,
        REVEAL_TIMEOUT,
        CONTRACTING_WINDOW,
        DELIVERY_WINDOW,
        { value: ESCROW },
      )) as SealedProcurement;
    contractAddress = await contract.getAddress();
  }

  async function bid(bidder: HardhatEthersSigner, priceGwei: bigint, value?: bigint) {
    const enc = await fhevm.createEncryptedInput(contractAddress, bidder.address).add64(priceGwei).encrypt();
    const hash = ethers.keccak256(ethers.toUtf8Bytes(`proposal of ${bidder.address}: ${priceGwei}`));
    return contract.connect(bidder).submitBid(enc.handles[0], enc.inputProof, hash, `ipfs://cid-${bidder.address}`, {
      value: value ?? (await contract.fixedDeposit()),
    });
  }

  async function bidWithEncrypted(bidder: HardhatEthersSigner, enc: { handles: Uint8Array[]; inputProof: Uint8Array }) {
    const hash = ethers.keccak256(ethers.toUtf8Bytes("reused"));
    return contract
      .connect(bidder)
      .submitBid(enc.handles[0], enc.inputProof, hash, "ipfs://reused", { value: await contract.fixedDeposit() });
  }

  async function closeBidding() {
    await network.provider.send("evm_setNextBlockTimestamp", [bidDeadline]);
  }

  async function warpTo(ts: bigint | number) {
    await network.provider.send("evm_setNextBlockTimestamp", [Number(ts)]);
  }

  async function decryptResult() {
    return fetchDecryptedTally(fhevm, contract);
  }

  async function finalizeAndReveal() {
    await closeBidding();
    await (await contract.finalize()).wait();
    const { clearPrice, clearIdx, proof } = await decryptResult();
    await (await contract.reveal(clearPrice, clearIdx, proof)).wait();
    return { clearPrice, clearIdx };
  }

  /** winner posts the bond; returns the top-up that was required */
  async function contractAsWinner(w: HardhatEthersSigner) {
    const required = await contract.performanceBond();
    const topUp = required - (await contract.fixedDeposit());
    await (await contract.connect(w).depositPerformanceBond({ value: topUp })).wait();
    return { required, topUp };
  }

  async function expectEscrowDrained(parties: HardhatEthersSigner[]) {
    for (const p of parties) {
      if ((await contract.pendingReturns(p.address)) > 0n) {
        await contract.connect(p).withdraw();
      }
    }
    expect(await ethers.provider.getBalance(contractAddress)).to.eq(0n);
  }

  // ── notice / bidding ──

  it("constructor requires the full budget escrow (gwei-scaled) and sane params", async function () {
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    const factory = (await ethers.getContractFactory("SealedProcurement")) as SealedProcurement__factory;
    const args: CtorArgs = [
      signers.arbiter.address,
      MAX_BUDGET,
      0n,
      now + BID_WINDOW,
      DEPOSIT,
      BOND_RATE,
      REVEAL_TIMEOUT,
      CONTRACTING_WINDOW,
      DELIVERY_WINDOW,
    ];
    await expect(factory.connect(signers.buyer).deploy(...args, { value: ESCROW - 1n })).to.be.revertedWithCustomError(
      factory,
      "WrongEscrow",
    );
    await expect(
      factory.connect(signers.arbiter).deploy(...args, { value: ESCROW }), // arbiter == buyer
    ).to.be.revertedWithCustomError(factory, "BadParams");
    const zeroDeposit: CtorArgs = [...args];
    zeroDeposit[4] = 0n; // fixedDeposit = 0 must be rejected
    await expect(
      factory.connect(signers.buyer).deploy(...zeroDeposit, { value: ESCROW }),
    ).to.be.revertedWithCustomError(factory, "BadParams");
  });

  it("buyer and arbiter cannot bid (would break 2-of-3 vote counting)", async function () {
    await expect(bid(signers.buyer, 1000n)).to.be.revertedWithCustomError(contract, "PartyCannotBid");
    await expect(bid(signers.arbiter, 1000n)).to.be.revertedWithCustomError(contract, "PartyCannotBid");
  });

  it("duplicate bid reverts", async function () {
    const [a] = signers.bidders;
    await bid(a, 1000n);
    await expect(bid(a, 2000n)).to.be.revertedWithCustomError(contract, "AlreadyBid");
  });

  it("wrong deposit reverts", async function () {
    const [a] = signers.bidders;
    await expect(bid(a, 1000n, DEPOSIT - 1n)).to.be.revertedWithCustomError(contract, "WrongDeposit");
    await expect(bid(a, 1000n, DEPOSIT + 1n)).to.be.revertedWithCustomError(contract, "WrongDeposit");
  });

  it("boundary: at exactly bidDeadline submit reverts and finalize succeeds (ADR-009)", async function () {
    const [a, b] = signers.bidders;
    await bid(a, 1000n);
    await expect(contract.finalize()).to.be.revertedWithCustomError(contract, "BiddingNotClosed");
    await closeBidding(); // next block timestamp == bidDeadline
    await expect(bid(b, 900n)).to.be.revertedWithCustomError(contract, "BiddingClosed");
    await expect(contract.finalize()).to.emit(contract, "RevealReady");
  });

  // ── tally / reveal ──

  it("lowest bid wins; losers and buyer surplus refunded, winner deposit held (spec §5)", async function () {
    const [a, b, c] = signers.bidders;
    await bid(a, 1000n);
    await bid(b, 800n);
    await bid(c, 900n);

    const { clearPrice, clearIdx } = await finalizeAndReveal();
    expect(clearIdx).to.eq(1n);
    expect(clearPrice).to.eq(800n);
    expect(await contract.winner()).to.eq(b.address);
    expect(await contract.winningPrice()).to.eq(800n);
    expect(await contract.phase()).to.eq(3n); // Revealed

    // losers pull their deposit back; buyer gets the budget surplus in wei (ADR-013/019)
    expect(await contract.pendingReturns(a.address)).to.eq(DEPOSIT);
    expect(await contract.pendingReturns(b.address)).to.eq(0n); // winner: held for bond conversion (ADR-012)
    expect(await contract.pendingReturns(signers.buyer.address)).to.eq((MAX_BUDGET - 800n) * GWEI);
    await expect(contract.connect(a).withdraw()).to.changeEtherBalance(a, DEPOSIT);
    await expect(contract.connect(c).withdraw()).to.changeEtherBalance(c, DEPOSIT);
    await expect(contract.connect(b).withdraw()).to.be.revertedWithCustomError(contract, "NothingToWithdraw");
  });

  it("no bidders -> failed tender, buyer refunded without reveal round-trip", async function () {
    await closeBidding();
    await expect(contract.finalize()).to.emit(contract, "NoValidBid");
    expect(await contract.phase()).to.eq(7n); // Failed
    expect(await contract.pendingReturns(signers.buyer.address)).to.eq(ESCROW);
    await expectEscrowDrained([signers.buyer]);
  });

  it("single bidder wins normally", async function () {
    const [a] = signers.bidders;
    await bid(a, 4321n);
    const { clearPrice, clearIdx } = await finalizeAndReveal();
    expect(clearIdx).to.eq(0n);
    expect(clearPrice).to.eq(4321n);
    expect(await contract.winner()).to.eq(a.address);
  });

  it("tie: earlier bid wins (strict lt, spec §4)", async function () {
    const [a, b] = signers.bidders;
    await bid(a, 500n);
    await bid(b, 500n);
    const { clearIdx } = await finalizeAndReveal();
    expect(clearIdx).to.eq(0n);
    expect(await contract.winner()).to.eq(a.address);
  });

  it("all bids over budget -> sentinel, failed tender, everyone refunded, escrow drains", async function () {
    const [a, b] = signers.bidders;
    await bid(a, MAX_BUDGET + 1n);
    await bid(b, 99_999n);

    await closeBidding();
    await (await contract.finalize()).wait();
    const { clearPrice, clearIdx, proof } = await decryptResult();
    expect(clearIdx).to.eq(IDX_SENTINEL);
    expect(clearPrice).to.eq(PRICE_SENTINEL);

    await expect(contract.reveal(clearPrice, clearIdx, proof)).to.emit(contract, "NoValidBid");
    expect(await contract.phase()).to.eq(7n); // Failed
    await expectEscrowDrained([a, b, signers.buyer]);
  });

  it("invalid bid is excluded silently (over budget among valid ones)", async function () {
    const [a, b] = signers.bidders;
    await bid(a, MAX_BUDGET + 1n); // invalid, but cheaper than b
    await bid(b, 9000n);
    const { clearPrice, clearIdx } = await finalizeAndReveal();
    expect(clearIdx).to.eq(1n);
    expect(clearPrice).to.eq(9000n);
  });

  it("floorPrice > 0 excludes dumping bids; floorPrice == 0 disables the check (ADR-008)", async function () {
    await deploy({ floorPrice: 100n });
    const [a, b] = signers.bidders;
    await bid(a, 50n); // below floor -> invalid
    await bid(b, 200n);
    const { clearPrice, clearIdx } = await finalizeAndReveal();
    expect(clearIdx).to.eq(1n);
    expect(clearPrice).to.eq(200n);

    await deploy();
    await bid(a, 50n);
    const res = await finalizeAndReveal();
    expect(res.clearIdx).to.eq(0n);
    expect(res.clearPrice).to.eq(50n);
  });

  it("reveal is one-shot (replay protection)", async function () {
    const [a] = signers.bidders;
    await bid(a, 1000n);
    await closeBidding();
    await (await contract.finalize()).wait();
    const { clearPrice, clearIdx, proof } = await decryptResult();
    await (await contract.reveal(clearPrice, clearIdx, proof)).wait();
    await expect(contract.reveal(clearPrice, clearIdx, proof)).to.be.revertedWithCustomError(contract, "WrongPhase");
  });

  it("forged cleartext is rejected by KMS signature check", async function () {
    const [a, b] = signers.bidders;
    await bid(a, 1000n);
    await bid(b, 800n);
    await closeBidding();
    await (await contract.finalize()).wait();
    const { clearIdx, proof } = await decryptResult();
    await expect(contract.reveal(1n, clearIdx, proof)).to.be.reverted; // lower price
    await expect(contract.reveal(800n, 0n, proof)).to.be.reverted; // different winner
  });

  it("finalize before deadline and double finalize revert", async function () {
    const [a] = signers.bidders;
    await bid(a, 1000n);
    await expect(contract.finalize()).to.be.revertedWithCustomError(contract, "BiddingNotClosed");
    await closeBidding();
    await (await contract.finalize()).wait();
    await expect(contract.finalize()).to.be.revertedWithCustomError(contract, "WrongPhase");
  });

  // ── reveal escape hatch (ADR-014/017) ──

  it("abortReveal is anchored to finalize, not bidDeadline (griefing regression)", async function () {
    const [a, b] = signers.bidders;
    await bid(a, 1000n);
    await bid(b, 900n);

    // attacker waits far past bidDeadline + revealTimeout BEFORE finalizing
    await warpTo(bidDeadline + 3 * REVEAL_TIMEOUT);
    await (await contract.finalize()).wait();
    // immediate abort must fail: the clock starts at finalize (ADR-017)
    await expect(contract.abortReveal()).to.be.revertedWithCustomError(contract, "TooEarlyToAbort");

    const finalizedAt = await contract.finalizedAt();
    await warpTo(finalizedAt + BigInt(REVEAL_TIMEOUT));
    await expect(contract.abortReveal()).to.emit(contract, "RevealAborted");
    expect(await contract.phase()).to.eq(7n); // Failed

    // a late valid proof can no longer land (one-shot consistency)
    const { clearPrice, clearIdx, proof } = await decryptResult();
    await expect(contract.reveal(clearPrice, clearIdx, proof)).to.be.revertedWithCustomError(contract, "WrongPhase");
    await expectEscrowDrained([a, b, signers.buyer]);
  });

  // ── contracting / inspection / settlement (ADR-012/013/015/017/018) ──

  it("full lifecycle: bond floored at deposit (zero top-up), 2 approvals, settle; escrow drains", async function () {
    const [a, b, c] = signers.bidders;
    await bid(a, 1000n);
    await bid(b, 800n);
    await bid(c, 900n);
    await finalizeAndReveal(); // winner b at 800 gwei

    // rate bond (80 gwei in wei) < fixedDeposit -> floored at the deposit (ADR-018)
    expect(await contract.performanceBond()).to.eq(DEPOSIT);
    await expect(contract.connect(b).depositPerformanceBond({ value: 0 }))
      .to.emit(contract, "PerformanceBondDeposited")
      .withArgs(b.address, DEPOSIT);
    expect(await contract.phase()).to.eq(4n); // Contracted

    await contract.connect(signers.buyer).submitInspection(true);
    await contract.connect(signers.arbiter).submitInspection(true);
    expect(await contract.phase()).to.eq(5n); // Inspected

    await expect(contract.settle())
      .to.emit(contract, "Settled")
      .withArgs(b.address, 800n * GWEI);
    expect(await contract.pendingReturns(b.address)).to.eq(800n * GWEI + DEPOSIT);
    await expect(contract.settle()).to.be.revertedWithCustomError(contract, "WrongPhase"); // double settle
    await expect(contract.forfeit()).to.be.revertedWithCustomError(contract, "WrongPhase"); // forfeit after settle
    await expectEscrowDrained([a, b, c, signers.buyer]);
  });

  it("bond top-up path: pays max(rate bond, deposit) minus converted deposit", async function () {
    await deploy({ deposit: 10n }); // tiny deposit -> rate bond dominates
    const [a] = signers.bidders;
    await bid(a, 800n);
    await finalizeAndReveal();

    const rateBond = (800n * GWEI * BOND_RATE) / 10_000n; // 80 gwei in wei
    expect(await contract.performanceBond()).to.eq(rateBond);
    await expect(contract.connect(a).depositPerformanceBond({ value: rateBond - 11n })).to.be.revertedWithCustomError(
      contract,
      "WrongBond",
    );
    await expect(contract.connect(a).depositPerformanceBond({ value: rateBond - 10n }))
      .to.emit(contract, "PerformanceBondDeposited")
      .withArgs(a.address, rateBond);
  });

  it("only the winner may post the bond, only within the contracting window (strict boundary)", async function () {
    const [a, b] = signers.bidders;
    await bid(a, 800n);
    await bid(b, 900n);
    await finalizeAndReveal(); // winner a

    await expect(contract.connect(b).depositPerformanceBond({ value: 0 })).to.be.revertedWithCustomError(
      contract,
      "NotWinner",
    );
    // at exactly revealedAt + contractingWindow: contracting closed AND forfeit open (complementary)
    const revealedAt = await contract.revealedAt();
    await warpTo(revealedAt + BigInt(CONTRACTING_WINDOW));
    await expect(contract.connect(a).depositPerformanceBond({ value: 0 })).to.be.revertedWithCustomError(
      contract,
      "ContractingClosed",
    );
    await expect(contract.forfeit()).to.emit(contract, "Forfeited").withArgs(a.address, DEPOSIT);
    // buyer: budget surplus + payment back + winner's deposit as penalty
    expect(await contract.pendingReturns(signers.buyer.address)).to.eq(
      (MAX_BUDGET - 800n) * GWEI + 800n * GWEI + DEPOSIT,
    );
    await expectEscrowDrained([a, b, signers.buyer]);
  });

  it("votes are revocable; a revoked rejection can still pass inspection (ADR-015)", async function () {
    const [a] = signers.bidders;
    await bid(a, 800n);
    await finalizeAndReveal();
    await contractAsWinner(a);

    await expect(contract.connect(a).submitInspection(true)).to.emit(contract, "InspectionSigned");
    await expect(contract.connect(signers.bidders[1]).submitInspection(true)).to.be.revertedWithCustomError(
      contract,
      "NotInspector",
    );

    // buyer rejects, then revokes to approve -> inspection passes (2 approvals)
    await contract.connect(signers.buyer).submitInspection(false);
    await expect(contract.forfeit()).to.be.revertedWithCustomError(contract, "ForfeitNotAvailable");
    await contract.connect(signers.buyer).submitInspection(true);
    expect(await contract.phase()).to.eq(5n); // Inspected
  });

  it("two standing rejections forfeit the bond to the buyer early; escrow drains", async function () {
    const [a] = signers.bidders;
    await bid(a, 800n);
    await finalizeAndReveal();
    const { required } = await contractAsWinner(a);

    await contract.connect(signers.buyer).submitInspection(false);
    await contract.connect(signers.arbiter).submitInspection(false);
    await expect(contract.forfeit()).to.emit(contract, "Forfeited").withArgs(a.address, required);
    expect(await contract.phase()).to.eq(7n); // Failed
    await expectEscrowDrained([a, signers.buyer]);
  });

  it("delivery window ends without two approvals -> inspection closed, forfeit (strict boundary)", async function () {
    const [a] = signers.bidders;
    await bid(a, 800n);
    await finalizeAndReveal();
    await contractAsWinner(a);
    await contract.connect(signers.buyer).submitInspection(true); // only one approval

    await expect(contract.forfeit()).to.be.revertedWithCustomError(contract, "ForfeitNotAvailable");
    const contractedAt = await contract.contractedAt();
    await warpTo(contractedAt + BigInt(DELIVERY_WINDOW));
    await expect(contract.connect(signers.arbiter).submitInspection(true)).to.be.revertedWithCustomError(
      contract,
      "InspectionClosed",
    );
    await expect(contract.forfeit()).to.emit(contract, "Forfeited");
    await expectEscrowDrained([a, signers.buyer]);
  });

  it("winner never contracts -> deposit forfeited after the contracting window; escrow drains", async function () {
    const [a] = signers.bidders;
    await bid(a, 800n);
    await finalizeAndReveal();

    await expect(contract.forfeit()).to.be.revertedWithCustomError(contract, "ForfeitNotAvailable");
    const revealedAt = await contract.revealedAt();
    await warpTo(revealedAt + BigInt(CONTRACTING_WINDOW));
    await expect(contract.forfeit()).to.emit(contract, "Forfeited").withArgs(a.address, DEPOSIT);
    await expectEscrowDrained([a, signers.buyer]);
  });

  it("settle requires the Inspected phase", async function () {
    const [a] = signers.bidders;
    await bid(a, 800n);
    await finalizeAndReveal();
    await expect(contract.settle()).to.be.revertedWithCustomError(contract, "WrongPhase");
  });

  // ── coverage hardening: constructor matrix, phase guards, FHE boundaries ──

  it("constructor rejects every invalid notice parameter (BadParams matrix)", async function () {
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    const factory = (await ethers.getContractFactory("SealedProcurement")) as SealedProcurement__factory;
    const good: CtorArgs = [
      signers.arbiter.address,
      MAX_BUDGET,
      0n,
      now + BID_WINDOW,
      DEPOSIT,
      BOND_RATE,
      REVEAL_TIMEOUT,
      CONTRACTING_WINDOW,
      DELIVERY_WINDOW,
    ];
    const bad: [number, string | number | bigint, string][] = [
      [0, ethers.ZeroAddress, "zero arbiter"],
      [3, now, "bid deadline in the past"],
      [1, 0n, "zero budget"],
      [2, MAX_BUDGET + 1n, "floor above budget"],
      [5, 10_001n, "rate above 100%"],
      [6, 0, "zero reveal timeout"],
      [7, 0, "zero contracting window"],
      [8, 0, "zero delivery window"],
    ];
    for (const [idx, value, label] of bad) {
      const args: CtorArgs = [...good];
      args[idx] = value;
      await expect(
        factory.connect(signers.buyer).deploy(...args, { value: ESCROW }),
        label,
      ).to.be.revertedWithCustomError(factory, "BadParams");
    }
  });

  it("phase guards: bid after finalize, premature abort, double bond, early inspection", async function () {
    const [a, b] = signers.bidders;
    await bid(a, 800n);
    await expect(contract.abortReveal()).to.be.revertedWithCustomError(contract, "WrongPhase"); // still Open
    await expect(contract.connect(a).submitInspection(true)).to.be.revertedWithCustomError(contract, "WrongPhase");
    expect(await contract.bidCount()).to.eq(1n);

    await finalizeAndReveal();
    await expect(bid(b, 900n)).to.be.revertedWithCustomError(contract, "NotOpen"); // Revealed
    await expect(contract.abortReveal()).to.be.revertedWithCustomError(contract, "WrongPhase"); // past RevealPending

    await contractAsWinner(a);
    await expect(contract.connect(a).depositPerformanceBond({ value: 0 })).to.be.revertedWithCustomError(
      contract,
      "WrongPhase", // double bond
    );
  });

  it("FHE validity boundaries are inclusive: price == maxBudget and price == floorPrice are valid", async function () {
    const [a] = signers.bidders;
    await bid(a, MAX_BUDGET); // exactly at the budget ceiling (le)
    let res = await finalizeAndReveal();
    expect(res.clearIdx).to.eq(0n);
    expect(res.clearPrice).to.eq(MAX_BUDGET);

    await deploy({ floorPrice: 100n });
    await bid(a, 100n); // exactly at the dumping floor (ge)
    res = await finalizeAndReveal();
    expect(res.clearIdx).to.eq(0n);
    expect(res.clearPrice).to.eq(100n);
  });

  it("winner + arbiter approvals pass inspection without the buyer (2-of-3, no buyer veto)", async function () {
    const [a] = signers.bidders;
    await bid(a, 800n);
    await finalizeAndReveal();
    await contractAsWinner(a);

    await contract.connect(signers.buyer).submitInspection(false); // buyer objects
    await contract.connect(a).submitInspection(true);
    await contract.connect(signers.arbiter).submitInspection(true);
    expect(await contract.phase()).to.eq(5n); // Inspected — arbiter broke the tie
    await contract.settle();
    await expectEscrowDrained([a, signers.buyer]);
  });

  it("pull pattern isolates a refund recipient that rejects ETH (EthTransferFailed)", async function () {
    const [x] = signers.bidders;
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    const helperFactory = await ethers.getContractFactory("RejectingBuyer");
    const helper = await helperFactory.deploy(signers.arbiter.address, MAX_BUDGET, now + BID_WINDOW, DEPOSIT, {
      value: ESCROW,
    });
    await helper.waitForDeployment();
    const notice = await ethers.getContractAt("SealedProcurement", await helper.notice());
    const noticeAddress = await notice.getAddress();

    // a second claimant: x's over-budget bid is invalid, so the tender fails and x is owed the deposit back
    const enc = await fhevm
      .createEncryptedInput(noticeAddress, x.address)
      .add64(MAX_BUDGET + 1n)
      .encrypt();
    const hash = ethers.keccak256(ethers.toUtf8Bytes("over budget"));
    await notice.connect(x).submitBid(enc.handles[0], enc.inputProof, hash, "ipfs://over-budget", { value: DEPOSIT });

    await warpTo(now + BID_WINDOW);
    await (await notice.finalize()).wait();
    const { clearPrice, clearIdx, proof } = await fetchDecryptedTally(fhevm, notice);
    expect(clearIdx).to.eq(IDX_SENTINEL); // no valid bid
    await (await notice.reveal(clearPrice, clearIdx, proof)).wait(); // failed tender: helper + x both credited

    expect(await notice.pendingReturns(await helper.getAddress())).to.eq(ESCROW);
    expect(await notice.pendingReturns(x.address)).to.eq(DEPOSIT);
    await expect(helper.doWithdraw()).to.be.revertedWithCustomError(notice, "EthTransferFailed");
    // the rejecting recipient blocks only itself: its claim survives, and the other claimant withdraws fine
    expect(await notice.pendingReturns(await helper.getAddress())).to.eq(ESCROW);
    await expect(notice.connect(x).withdraw()).to.changeEtherBalance(x, DEPOSIT);
    expect(await ethers.provider.getBalance(noticeAddress)).to.eq(ESCROW); // only the rejecter's claim remains
  });

  // ── scenario hardening: attacks, domain rules, invariants, races ──

  it("a stolen inputProof cannot be submitted by another bidder ((contract, user) binding)", async function () {
    const [a, b] = signers.bidders;
    // 'a' encrypts a bid bound to (contract, a) — 'b' tries to submit it as their own
    const enc = await fhevm.createEncryptedInput(contractAddress, a.address).add64(777n).encrypt();
    const hash = ethers.keccak256(ethers.toUtf8Bytes("stolen"));
    await expect(
      contract.connect(b).submitBid(enc.handles[0], enc.inputProof, hash, "ipfs://stolen", { value: DEPOSIT }),
    ).to.be.revertedWithCustomError(inputVerifierErrors, "InvalidSigner"); // (contract, user) mismatch, not some other guard
    // the legitimate owner can still use it
    await expect(contract.connect(a).submitBid(enc.handles[0], enc.inputProof, hash, "ipfs://own", { value: DEPOSIT }))
      .to.emit(contract, "BidSubmitted")
      .withArgs(a.address, hash, "ipfs://own");
  });

  it("an inputProof bound to another contract is rejected", async function () {
    const [a] = signers.bidders;
    const other = contract; // current notice — keep a handle for the positive control
    const otherAddress = contractAddress;
    await deploy(); // fresh notice at a new address
    const enc = await fhevm.createEncryptedInput(otherAddress, a.address).add64(777n).encrypt();
    await expect(bidWithEncrypted(a, enc)).to.be.revertedWithCustomError(inputVerifierErrors, "InvalidSigner"); // bound to the old contract
    // positive control: the very same ciphertext is accepted by the contract it is bound to
    const hash = ethers.keccak256(ethers.toUtf8Bytes("reused"));
    await expect(
      other.connect(a).submitBid(enc.handles[0], enc.inputProof, hash, "ipfs://reused", { value: DEPOSIT }),
    ).to.emit(other, "BidSubmitted");
  });

  it("domain rule: a zero-price bid is valid without a floor and wins (floorPrice guards dumping)", async function () {
    const [a, b] = signers.bidders;
    await bid(a, 0n);
    await bid(b, 500n);
    const res = await finalizeAndReveal();
    expect(res.clearIdx).to.eq(0n); // zero bid wins — this is why ADR-008 exists
    expect(res.clearPrice).to.eq(0n);
  });

  it("same-block race: reveal and abortReveal at the timeout — first mined wins, funds stay consistent", async function () {
    const [a, b] = signers.bidders;
    await bid(a, 1000n);
    await bid(b, 900n);
    await closeBidding();
    await (await contract.finalize()).wait();
    const { clearPrice, clearIdx, proof } = await decryptResult();

    const finalizedAt = await contract.finalizedAt();
    await network.provider.send("evm_setAutomine", [false]);
    try {
      await warpTo(finalizedAt + BigInt(REVEAL_TIMEOUT));
      const revealTx = await contract.reveal(clearPrice, clearIdx, proof, { gasLimit: 1_000_000 });
      const abortTx = await contract.connect(signers.bidders[3]).abortReveal({ gasLimit: 1_000_000 });
      await network.provider.send("evm_mine", []);
      const revealRcpt = await ethers.provider.getTransactionReceipt(revealTx.hash);
      const abortRcpt = await ethers.provider.getTransactionReceipt(abortTx.hash);
      expect(revealRcpt, "reveal tx must be in the mined block").to.not.eq(null);
      expect(abortRcpt, "abort tx must be in the mined block").to.not.eq(null);
      // both are individually valid at the boundary; hardhat mines equal-fee txs in arrival
      // order, so the reveal (sent first) wins and the competing abort reverts (ADR-014 trade-off)
      expect(revealRcpt!.status).to.eq(1);
      expect(abortRcpt!.status).to.eq(0);
    } finally {
      await network.provider.send("evm_mine", []); // consume any leftover pinned timestamp / pending tx
      await network.provider.send("evm_setAutomine", [true]);
    }
    expect(await contract.phase()).to.eq(3n); // Revealed — never stuck in RevealPending
    // funds stay consistent: the losing abort left no trace, the tender completes and drains to zero
    await contractAsWinner(b);
    await contract.connect(signers.buyer).submitInspection(true);
    await contract.connect(signers.arbiter).submitInspection(true);
    await contract.settle();
    await expectEscrowDrained([a, b, signers.buyer]);
  });

  it("invariant: escrow drains to zero across randomized bid sets and terminal paths", async function () {
    this.timeout(240_000);
    // deterministic PRNG (mulberry32) — reproducible, no Date.now
    let seed = 0xc0ffee;
    const rand = () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const PATHS = ["settle", "rejectForfeit", "neverContract", "abort", "expireForfeit"] as const;
    // Paths are consumed from a round-robin queue only when a round can actually drive them
    // (a raw PRNG draw can starve a path — seed 0xc0ffee never drew expireForfeit); bids stay random.
    const executed: string[] = [];
    let pathCursor = 0;

    for (let round = 0; round < 8; round++) {
      await deploy();
      const n = Math.floor(rand() * 6); // 0..5 bids
      const bidders = signers.bidders.slice(0, n);
      for (let i = 0; i < n; i++) {
        // some prices intentionally exceed the budget (invalid bids)
        const price = BigInt(Math.floor(rand() * Number(MAX_BUDGET) * 1.4) + 1);
        await bid(bidders[i], price);
      }
      const path = PATHS[pathCursor % PATHS.length];
      await closeBidding();
      await (await contract.finalize()).wait();

      let expectedPhase = 7n; // Failed, unless a settle round completes
      let ran: (typeof PATHS)[number] | null = null;
      if ((await contract.phase()) !== 7n) {
        if (path === "abort") {
          await warpTo((await contract.finalizedAt()) + BigInt(REVEAL_TIMEOUT));
          await (await contract.abortReveal()).wait();
          ran = path;
        } else {
          const { clearPrice, clearIdx, proof } = await decryptResult();
          await (await contract.reveal(clearPrice, clearIdx, proof)).wait();
          if ((await contract.phase()) === 3n) {
            // a real winner exists
            const winnerAddr = await contract.winner();
            const w = bidders.find((s) => s.address === winnerAddr)!;
            if (path === "neverContract") {
              await warpTo((await contract.revealedAt()) + BigInt(CONTRACTING_WINDOW));
              await (await contract.forfeit()).wait();
            } else {
              await contractAsWinner(w);
              if (path === "rejectForfeit") {
                await contract.connect(signers.buyer).submitInspection(false);
                await contract.connect(signers.arbiter).submitInspection(false);
                await (await contract.forfeit()).wait();
              } else if (path === "expireForfeit") {
                await warpTo((await contract.contractedAt()) + BigInt(DELIVERY_WINDOW));
                await (await contract.forfeit()).wait();
              } else {
                await contract.connect(signers.buyer).submitInspection(true);
                await contract.connect(signers.arbiter).submitInspection(true);
                await (await contract.settle()).wait();
                expectedPhase = 6n;
              }
            }
            ran = path;
          }
        }
      }
      if (ran !== null) {
        executed.push(ran);
        pathCursor++;
      }
      // invariant: whatever happened, every wei is claimable and the escrow empties
      await expectEscrowDrained([...bidders, signers.buyer]);
      expect(await contract.phase(), `round ${round}: path=${path}, n=${n}`).to.eq(expectedPhase);
    }
    // the queue only advances on execution, so 8 rounds must have driven every terminal path
    expect(new Set(executed).size, `executed paths: ${executed.join(", ")}`).to.eq(PATHS.length);
  });

  // ── HCU (ADR-011) ──

  it("measures finalize HCU (theory: 281k global / 226k depth per bid)", async function () {
    const n = 5;
    for (let i = 0; i < n; i++) {
      await bid(signers.bidders[i], BigInt(1000 + i));
    }
    await closeBidding();
    const receipt = await (await contract.finalize()).wait();
    const hcu = fhevm.computeTransactionHCU(receipt!);
    console.log(`        finalize n=${n}: globalHCU=${hcu.globalHCU}, maxHCUDepth=${hcu.maxHCUDepth}`);
    expect(hcu.globalHCU).to.be.lessThan(20_000_000);
    expect(hcu.maxHCUDepth).to.be.lessThan(5_000_000);
  });

  it("MAX_BIDS cap: 20 bids finalize under the HCU depth limit, the 21st is rejected (ADR-011)", async function () {
    this.timeout(120_000);
    const all = await ethers.getSigners();
    const bidders = all.slice(2, 2 + 21);

    for (let i = 0; i < 20; i++) {
      await bid(bidders[i], BigInt(1000 + i));
    }
    await expect(bid(bidders[20], 999n)).to.be.revertedWithCustomError(contract, "TooManyBids");

    await closeBidding();
    const receipt = await (await contract.finalize()).wait();
    const hcu = fhevm.computeTransactionHCU(receipt!);
    console.log(`        finalize n=20: globalHCU=${hcu.globalHCU}, maxHCUDepth=${hcu.maxHCUDepth}`);
    expect(hcu.maxHCUDepth).to.be.lessThan(5_000_000);
    // measured boundary without the cap (2026-07-10): n=22 depth 4,972,032 ok, n=23 reverts
  });
});
