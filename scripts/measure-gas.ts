import { ethers, fhevm, network } from "hardhat";

import { fetchDecryptedTally } from "../client/reveal";
import { SealedProcurement__factory } from "../types";

const IDX_SENTINEL = 4294967295n; // type(uint32).max — reveal's failed-tender marker

/**
 * Measures the actual gas of one full happy-path lifecycle (n = 3 bids).
 *
 * Usage: npx hardhat node                                            (separate terminal)
 *        npx hardhat --network localhost run scripts/measure-gas.ts
 *
 * NOTE: figures come from the fhevm plugin's MOCK host contracts, so the FHE-heavy
 * transactions (submitBid/finalize/reveal) are not representative of Sepolia;
 * thesis-notes §6 requires the Sepolia E2E task for those numbers.
 */
async function main() {
  if (network.name !== "localhost") {
    throw new Error(
      `measure-gas.ts only works against a localhost mock node (got network '${network.name}'): ` +
        "start `npx hardhat node`, then run `npx hardhat --network localhost run scripts/measure-gas.ts`",
    );
  }
  await fhevm.initializeCLIApi();
  const gas: Record<string, bigint> = {};
  const [buyer, arbiter, a, b, c] = await ethers.getSigners();
  const now = (await ethers.provider.getBlock("latest"))!.timestamp;
  const deadline = now + 3600;

  const factory = (await ethers.getContractFactory("SealedProcurement", buyer)) as SealedProcurement__factory;
  const contract = await factory.deploy(
    arbiter.address,
    10_000n,
    0n,
    deadline,
    ethers.parseEther("0.01"),
    1000n,
    3600,
    3600,
    3600,
    { value: 10_000n * 1_000_000_000n },
  );
  const depRcpt = await contract.deploymentTransaction()!.wait();
  gas["deploy (notice)"] = depRcpt!.gasUsed;
  const addr = await contract.getAddress();

  const bidders = [a, b, c];
  const prices = [1000n, 800n, 900n];
  for (let i = 0; i < 3; i++) {
    const enc = await fhevm.createEncryptedInput(addr, bidders[i].address).add64(prices[i]).encrypt();
    const tx = await contract
      .connect(bidders[i])
      .submitBid(enc.handles[0], enc.inputProof, ethers.keccak256(ethers.toUtf8Bytes(`p${i}`)), `ipfs://c${i}`, {
        value: await contract.fixedDeposit(),
      });
    const r = await tx.wait();
    // bid #1 pays the bids-array initialization; later bids are cheaper — record each
    gas[`submitBid #${i + 1}${i === 0 ? " (init)" : ""}`] = r!.gasUsed;
  }

  await network.provider.send("evm_setNextBlockTimestamp", [deadline]);
  gas["finalize (n=3)"] = (await (await contract.finalize()).wait())!.gasUsed;

  const { clearPrice, clearIdx, proof } = await fetchDecryptedTally(fhevm, contract);
  if (clearIdx === IDX_SENTINEL) {
    throw new Error("failed tender: no bid within budget — adjust the deploy budget or the bid prices");
  }
  gas["reveal (n=3)"] = (await (await contract.reveal(clearPrice, clearIdx, proof)).wait())!.gasUsed;

  const winner = bidders[Number(clearIdx)];
  const topUp = (await contract.performanceBond()) - (await contract.fixedDeposit());
  gas["depositPerformanceBond"] = (await (
    await contract.connect(winner).depositPerformanceBond({ value: topUp })
  ).wait())!.gasUsed;
  gas["submitInspection #1"] = (await (await contract.connect(buyer).submitInspection(true)).wait())!.gasUsed;
  // the deciding vote also pays the phase transition — record it separately
  gas["submitInspection #2 (decides)"] = (await (
    await contract.connect(arbiter).submitInspection(true)
  ).wait())!.gasUsed;
  gas["settle"] = (await (await contract.settle()).wait())!.gasUsed;

  // drain every claim: two losers, the winner (payment + bond), and the buyer surplus
  let withdrawCount = 0;
  for (const party of [...bidders, buyer]) {
    if ((await contract.pendingReturns(party.address)) > 0n) {
      withdrawCount += 1;
      const r = await (await contract.connect(party).withdraw()).wait();
      gas[`withdraw #${withdrawCount}${party === buyer ? " (buyer)" : party === winner ? " (winner)" : ""}`] =
        r!.gasUsed;
    }
  }
  if ((await ethers.provider.getBalance(addr)) !== 0n) {
    throw new Error("escrow did not drain to zero — gas table is incomplete");
  }

  console.log("tx                                  gasUsed");
  for (const [k, v] of Object.entries(gas)) console.log(`${k.padEnd(36)}${v}`);
  // exact sum of every transaction actually executed above — no per-tx extrapolation
  const total = Object.values(gas).reduce((sum, v) => sum + v, 0n);
  console.log(`\nfull happy path total = ${total} gas (actual sum of ${Object.keys(gas).length} txs, mock mode, n=3)`);
  for (const gwei of [1n, 2n, 10n, 30n]) {
    console.log(`  @ ${gwei} gwei -> ${ethers.formatEther(total * gwei * 1_000_000_000n)} ETH`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
