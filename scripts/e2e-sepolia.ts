import { writeFileSync } from "fs";
import { ethers, fhevm, network } from "hardhat";

import { uploadToIpfs } from "../client/ipfs";
import { encryptProposal } from "../client/proposal";
import { fetchDecryptedTally } from "../client/reveal";
import { SealedProcurement__factory } from "../types";

const IDX_SENTINEL = 4294967295n; // type(uint32).max — reveal's failed-tender marker

/**
 * One full lifecycle against the REAL Sepolia FHE stack. Records per-tx gas,
 * fees and wall-clock latency — in particular the finalize ->
 * publicDecrypt-proof delay that thesis-notes §6 needs and the mock cannot
 * measure.
 *
 * Scenarios (SCENARIO env, default "happy"):
 *   happy  — 3 bids incl. one over-budget (silently invalid); full escrow
 *            lifecycle through settle and every withdraw
 *   failed — every bid over budget; KMS reveals the sentinel, the tender
 *            fails and everyone is refunded
 *
 * Usage: SEPOLIA_RPC_URL=... [SCENARIO=failed] [BID_WINDOW_SEC=300] \
 *          npx hardhat --network sepolia run scripts/e2e-sepolia.ts
 *
 * Needs funded accounts (buyer = signer 0, arbiter = 1, bidders = 2..4); the
 * run takes real time because the bid deadline must actually pass on-chain
 * (strict boundary, ADR-009). The raw JSON lands next to this script.
 */

const SCENARIO = (process.env.SCENARIO ?? "happy") as "happy" | "failed";
const BUDGET_GWEI = 10_000n;
// happy: bidder C is over budget -> invalid, silently excluded
// failed: every bid over budget -> sentinel reveal, tender fails, everyone refunded
const PRICES_GWEI = SCENARIO === "happy" ? [800n, 950n, 12_000n] : [12_000n, 15_000n];
const BID_WINDOW_SEC = parseInt(process.env.BID_WINDOW_SEC ?? "900");
const DEPOSIT_ETH = "0.001";
const BOND_RATE_BP = 1000n;
const LONG_WINDOW = 86_400; // reveal/contracting/delivery windows we do not wait out

interface Step {
  step: string;
  txHash: string;
  gasUsed: string;
  feeEth: string;
  gasPriceGwei: string;
  wallMs: number;
}

const steps: Step[] = [];
const t0 = Date.now();

function elapsed(): string {
  return `${((Date.now() - t0) / 1000).toFixed(0)}s`;
}

async function record(step: string, txPromise: Promise<{ wait(): Promise<unknown> }>): Promise<void> {
  const started = Date.now();
  const tx = (await txPromise) as { hash: string; wait(): Promise<{ gasUsed: bigint; gasPrice: bigint } | null> };
  const receipt = (await tx.wait())!;
  const fee = receipt.gasUsed * receipt.gasPrice;
  steps.push({
    step,
    txHash: tx.hash,
    gasUsed: receipt.gasUsed.toString(),
    feeEth: ethers.formatEther(fee),
    gasPriceGwei: ethers.formatUnits(receipt.gasPrice, "gwei"),
    wallMs: Date.now() - started,
  });
  console.log(`[${elapsed()}] ${step}: ${receipt.gasUsed} gas (${tx.hash})`);
}

async function waitForChainTime(target: number, label: string): Promise<void> {
  for (;;) {
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    if (now > target) return;
    console.log(`[${elapsed()}] waiting for ${label}: chain time ${now} <= ${target} (${target - now}s left)`);
    await new Promise((r) => setTimeout(r, Math.min((target - now + 15) * 1000, 60_000)));
  }
}

async function main() {
  if (network.name !== "sepolia") {
    throw new Error(`e2e-sepolia.ts must run against Sepolia (got '${network.name}')`);
  }
  await fhevm.initializeCLIApi();
  const [buyer, arbiter, a, b, c] = await ethers.getSigners();
  const bidders = [a, b, c].slice(0, PRICES_GWEI.length);
  console.log(`[${elapsed()}] scenario: ${SCENARIO} (${PRICES_GWEI.length} bids, budget ${BUDGET_GWEI} gwei)`);

  const now = (await ethers.provider.getBlock("latest"))!.timestamp;
  const deadline = now + BID_WINDOW_SEC;

  console.log(`[${elapsed()}] deploying notice: budget=${BUDGET_GWEI} gwei, deadline in ${BID_WINDOW_SEC}s`);
  const factory = (await ethers.getContractFactory("SealedProcurement", buyer)) as SealedProcurement__factory;
  const contract = await factory.deploy(
    arbiter.address,
    BUDGET_GWEI,
    0n,
    deadline,
    ethers.parseEther(DEPOSIT_ETH),
    BOND_RATE_BP,
    LONG_WINDOW,
    LONG_WINDOW,
    LONG_WINDOW,
    { value: BUDGET_GWEI * 1_000_000_000n },
  );
  const depRcpt = (await contract.deploymentTransaction()!.wait())!;
  const addr = await contract.getAddress();
  steps.push({
    step: "deploy (notice)",
    txHash: depRcpt.hash,
    gasUsed: depRcpt.gasUsed.toString(),
    feeEth: ethers.formatEther(depRcpt.gasUsed * depRcpt.gasPrice),
    gasPriceGwei: ethers.formatUnits(depRcpt.gasPrice, "gwei"),
    wallMs: 0,
  });
  console.log(`[${elapsed()}] SealedProcurement deployed: ${addr} (resume via tasks/procurement.ts if this dies)`);

  for (let i = 0; i < bidders.length; i++) {
    const bidder = bidders[i];
    const { payload, proposalHash } = encryptProposal(Buffer.from(`sepolia e2e proposal ${i} — price sealed`));
    const cid = await uploadToIpfs(payload, { name: `e2e-proposal-${i}.enc` });
    const encStart = Date.now();
    const enc = await fhevm.createEncryptedInput(addr, bidder.address).add64(PRICES_GWEI[i]).encrypt();
    console.log(`[${elapsed()}] bid #${i + 1} input encrypted in ${Date.now() - encStart}ms (relayer ZKPoK)`);
    await record(
      `submitBid #${i + 1}${PRICES_GWEI[i] > BUDGET_GWEI ? " (over budget -> invalid)" : ""}`,
      contract.connect(bidder).submitBid(enc.handles[0], enc.inputProof, proposalHash, cid, {
        value: ethers.parseEther(DEPOSIT_ETH),
      }),
    );
  }

  await waitForChainTime(deadline, "bid deadline");
  await record(`finalize (n=${bidders.length})`, contract.finalize());
  const finalizedAt = Date.now();

  // Self-relay reveal: poll the relayer until the KMS proof is served.
  // The finalize->proof delay is the availability number thesis-notes §6 wants.
  let tally;
  for (let attempt = 1; ; attempt++) {
    try {
      tally = await fetchDecryptedTally(fhevm, contract);
      break;
    } catch (e) {
      if (attempt >= 40) throw e;
      console.log(`[${elapsed()}] publicDecrypt not ready (attempt ${attempt}): ${(e as Error).message.slice(0, 120)}`);
      await new Promise((r) => setTimeout(r, 15_000));
    }
  }
  const decryptLatencyMs = Date.now() - finalizedAt;
  console.log(
    `[${elapsed()}] KMS public decryption served after ${decryptLatencyMs}ms: price=${tally.clearPrice}, idx=${tally.clearIdx}`,
  );
  if (SCENARIO === "happy" && tally.clearIdx === IDX_SENTINEL) {
    throw new Error("failed tender — unexpected for the happy scenario");
  }
  if (SCENARIO === "failed" && tally.clearIdx !== IDX_SENTINEL) {
    throw new Error(`expected the failed-tender sentinel, got winner idx ${tally.clearIdx}`);
  }

  await record(
    SCENARIO === "failed" ? "reveal (failed tender -> refunds)" : "reveal",
    contract.reveal(tally.clearPrice, tally.clearIdx, tally.proof),
  );

  let winner;
  if (SCENARIO === "happy") {
    winner = bidders[Number(tally.clearIdx)];
    console.log(`[${elapsed()}] winner: ${winner.address} at ${tally.clearPrice} gwei`);
    const topUp = (await contract.performanceBond()) - (await contract.fixedDeposit());
    await record("depositPerformanceBond", contract.connect(winner).depositPerformanceBond({ value: topUp }));
    await record("submitInspection #1 (buyer)", contract.connect(buyer).submitInspection(true));
    await record("submitInspection #2 (arbiter, decides)", contract.connect(arbiter).submitInspection(true));
    await record("settle", contract.settle());
  }

  for (const party of [...bidders, buyer]) {
    if ((await contract.pendingReturns(party.address)) > 0n) {
      const who = party === buyer ? "buyer" : party === winner ? "winner" : SCENARIO === "failed" ? "bidder" : "loser";
      await record(`withdraw (${who})`, contract.connect(party).withdraw());
    }
  }
  const leftover = await ethers.provider.getBalance(addr);
  if (leftover !== 0n) throw new Error(`escrow did not drain to zero: ${leftover} wei left`);

  const totalGas = steps.reduce((s, x) => s + BigInt(x.gasUsed), 0n);
  const totalFee = steps.reduce((s, x) => s + ethers.parseEther(x.feeEth), 0n);
  console.log(`\ncontract: ${addr}`);
  console.log("step                                      gasUsed    fee(ETH)      wall(ms)");
  for (const s of steps) {
    console.log(`${s.step.padEnd(42)}${s.gasUsed.padStart(8)}  ${s.feeEth.slice(0, 12).padEnd(12)}  ${s.wallMs}`);
  }
  console.log(`\ntotal: ${totalGas} gas, ${ethers.formatEther(totalFee)} ETH over ${steps.length} txs`);
  console.log(`finalize -> KMS proof latency: ${decryptLatencyMs}ms`);

  const outPath = `${__dirname}/e2e-sepolia-result-${SCENARIO}.json`;
  writeFileSync(
    outPath,
    JSON.stringify(
      { scenario: SCENARIO, contract: addr, steps, totalGas: totalGas.toString(), decryptLatencyMs },
      null,
      2,
    ),
  );
  console.log(`raw results: ${outPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
