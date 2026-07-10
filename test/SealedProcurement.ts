import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm, network } from "hardhat";
import { SealedProcurement, SealedProcurement__factory } from "../types";

type Signers = {
  buyer: HardhatEthersSigner;
  arbiter: HardhatEthersSigner;
  bidders: HardhatEthersSigner[];
};

const MAX_BUDGET = 10_000n;
const DEPOSIT = ethers.parseEther("0.5");
const BID_WINDOW = 3600;
const IDX_SENTINEL = 4294967295n; // type(uint32).max
const PRICE_SENTINEL = 18446744073709551615n; // type(uint64).max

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

  async function deploy(floorPrice: bigint = 0n, maxBudget: bigint = MAX_BUDGET) {
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    bidDeadline = now + BID_WINDOW;
    const factory = (await ethers.getContractFactory("SealedProcurement")) as SealedProcurement__factory;
    contract = (await factory
      .connect(signers.buyer)
      .deploy(
        signers.arbiter.address,
        maxBudget,
        floorPrice,
        bidDeadline,
        bidDeadline + BID_WINDOW,
        DEPOSIT,
      )) as SealedProcurement;
    contractAddress = await contract.getAddress();
  }

  async function bid(bidder: HardhatEthersSigner, price: bigint, value: bigint = DEPOSIT) {
    const enc = await fhevm.createEncryptedInput(contractAddress, bidder.address).add64(price).encrypt();
    const hash = ethers.keccak256(ethers.toUtf8Bytes(`proposal of ${bidder.address}: ${price}`));
    return contract
      .connect(bidder)
      .submitBid(enc.handles[0], enc.inputProof, hash, `ipfs://cid-${bidder.address}`, { value });
  }

  async function closeBidding() {
    await network.provider.send("evm_setNextBlockTimestamp", [bidDeadline]);
  }

  async function decryptResult() {
    const [priceHandle, idxHandle] = await contract.revealHandles();
    const res = await fhevm.publicDecrypt([priceHandle, idxHandle]);
    const byHandle = (h: string) => {
      const key = Object.keys(res.clearValues).find((k) => k.toLowerCase() === h.toLowerCase());
      return res.clearValues[key!] as bigint;
    };
    return { clearPrice: byHandle(priceHandle), clearIdx: byHandle(idxHandle), proof: res.decryptionProof };
  }

  async function finalizeAndReveal() {
    await closeBidding();
    await (await contract.finalize()).wait();
    const { clearPrice, clearIdx, proof } = await decryptResult();
    await (await contract.reveal(clearPrice, clearIdx, proof)).wait();
    return { clearPrice, clearIdx };
  }

  it("lowest bid wins; losers refunded, winner deposit held (spec §5 verification example)", async function () {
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

    // losers pull their deposit back
    expect(await contract.pendingReturns(a.address)).to.eq(DEPOSIT);
    expect(await contract.pendingReturns(b.address)).to.eq(0n); // winner: held for performance bond (#8)
    await expect(contract.connect(a).withdraw()).to.changeEtherBalance(a, DEPOSIT);
    await expect(contract.connect(c).withdraw()).to.changeEtherBalance(c, DEPOSIT);
    await expect(contract.connect(b).withdraw()).to.be.revertedWithCustomError(contract, "NothingToWithdraw");
    expect(await ethers.provider.getBalance(contractAddress)).to.eq(DEPOSIT);
  });

  it("no bidders -> failed tender without reveal round-trip", async function () {
    await closeBidding();
    await expect(contract.finalize()).to.emit(contract, "NoValidBid");
    expect(await contract.phase()).to.eq(7n); // Failed
  });

  it("single bidder wins normally", async function () {
    const [a] = signers.bidders;
    await bid(a, 4321n);
    const { clearPrice, clearIdx } = await finalizeAndReveal();
    expect(clearIdx).to.eq(0n);
    expect(clearPrice).to.eq(4321n);
    expect(await contract.winner()).to.eq(a.address);
  });

  it("tie: earlier bid wins (strict lt, ADR-009/spec §4)", async function () {
    const [a, b] = signers.bidders;
    await bid(a, 500n);
    await bid(b, 500n);
    const { clearIdx } = await finalizeAndReveal();
    expect(clearIdx).to.eq(0n);
    expect(await contract.winner()).to.eq(a.address);
  });

  it("all bids over budget -> sentinel decrypts, failed tender, everyone refunded", async function () {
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
    await expect(contract.connect(a).withdraw()).to.changeEtherBalance(a, DEPOSIT);
    await expect(contract.connect(b).withdraw()).to.changeEtherBalance(b, DEPOSIT);
  });

  it("invalid bid is excluded silently (over budget among valid ones)", async function () {
    const [a, b] = signers.bidders;
    await bid(a, MAX_BUDGET + 1n); // invalid, but cheaper than b
    await bid(b, 9000n);
    const { clearPrice, clearIdx } = await finalizeAndReveal();
    expect(clearIdx).to.eq(1n);
    expect(clearPrice).to.eq(9000n);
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

  it("floorPrice > 0 excludes dumping bids; floorPrice == 0 disables the check (ADR-008)", async function () {
    await deploy(100n);
    const [a, b] = signers.bidders;
    await bid(a, 50n); // below floor -> invalid
    await bid(b, 200n);
    const { clearPrice, clearIdx } = await finalizeAndReveal();
    expect(clearIdx).to.eq(1n);
    expect(clearPrice).to.eq(200n);

    await deploy(0n);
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
    // claim a lower winning price than the real one
    await expect(contract.reveal(1n, clearIdx, proof)).to.be.reverted;
    // claim a different winner index
    await expect(contract.reveal(800n, 0n, proof)).to.be.reverted;
  });

  it("finalize before deadline and double finalize revert", async function () {
    const [a] = signers.bidders;
    await bid(a, 1000n);
    await expect(contract.finalize()).to.be.revertedWithCustomError(contract, "BiddingNotClosed");
    await closeBidding();
    await (await contract.finalize()).wait();
    await expect(contract.finalize()).to.be.revertedWithCustomError(contract, "WrongPhase");
  });

  it("measures finalize HCU for #7 (theory: 281k global / 226k depth per bid)", async function () {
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
