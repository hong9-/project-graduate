import { readFileSync } from "fs";
import { createServer, IncomingMessage, ServerResponse } from "http";
import { join } from "path";
import { task } from "hardhat/config";
import type { HardhatRuntimeEnvironment, TaskArguments } from "hardhat/types";

import { uploadToIpfs } from "../client/ipfs";
import { encryptProposal } from "../client/proposal";
import { fetchDecryptedTally } from "../client/reveal";

/**
 * Local lifecycle dashboard (web/dashboard.html + JSON API). The server signs
 * with the hardhat accounts, so this is a demo/ops console — NOT a public
 * dApp. Bind stays on 127.0.0.1 for that reason.
 *
 *   npx hardhat --network localhost dashboard          (mock — supports time travel)
 *   SEPOLIA_RPC_URL=... npx hardhat --network sepolia dashboard
 *
 * Roles follow tasks/procurement.ts: signer 0 = buyer, 1 = arbiter,
 * 2..4 = bidders. Prices/budget are uint64 gwei (ADR-019).
 */

const PHASES = ["Open", "Closed", "RevealPending", "Revealed", "Contracted", "Inspected", "Settled", "Failed"];
const IDX_SENTINEL = 4294967295n;

interface TxLogEntry {
  step: string;
  txHash: string;
  gasUsed: string;
  feeEth: string;
  wallMs: number;
  time: string;
}

interface Session {
  contract: string | null;
  log: TxLogEntry[];
  decryptLatencyMs: number | null;
  lastTally: { clearPrice: string; clearIdx: string } | null;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(payload);
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

task("dashboard", "Serve the local lifecycle dashboard (web UI + JSON API)")
  .addOptionalParam("port", "HTTP port", "8787")
  .setAction(async function (args: TaskArguments, hre: HardhatRuntimeEnvironment) {
    const { ethers, fhevm, network } = hre;
    const isMock = network.name === "localhost" || network.name === "hardhat";
    await fhevm.initializeCLIApi();
    const signers = await ethers.getSigners();
    const roleOf = (i: number): string => (i === 0 ? "buyer" : i === 1 ? "arbiter" : `bidder ${i - 1}`);

    const session: Session = { contract: null, log: [], decryptLatencyMs: null, lastTally: null };

    const getContract = async (signer = 0) => {
      if (!session.contract) throw new Error("no contract attached — deploy a notice or attach an address first");
      return ethers.getContractAt("SealedProcurement", session.contract, signers[signer]);
    };

    const record = async (
      step: string,
      txPromise: Promise<{ hash: string; wait(): Promise<{ gasUsed: bigint; gasPrice: bigint } | null> }>,
    ): Promise<TxLogEntry> => {
      const started = Date.now();
      const tx = await txPromise;
      const receipt = (await tx.wait())!;
      const entry: TxLogEntry = {
        step,
        txHash: tx.hash,
        gasUsed: receipt.gasUsed.toString(),
        feeEth: ethers.formatEther(receipt.gasUsed * receipt.gasPrice),
        wallMs: Date.now() - started,
        time: new Date().toISOString(),
      };
      session.log.push(entry);
      console.log(`  ${step}: ${receipt.gasUsed} gas (${tx.hash})`);
      return entry;
    };

    const state = async (): Promise<Record<string, unknown>> => {
      const block = await ethers.provider.getBlock("latest");
      const base = {
        network: network.name,
        chainId: network.config.chainId,
        mock: isMock,
        chainTime: block!.timestamp,
        contract: session.contract,
        log: session.log,
        decryptLatencyMs: session.decryptLatencyMs,
        lastTally: session.lastTally,
        signers: await Promise.all(
          signers.slice(0, 5).map(async (s, i) => ({
            index: i,
            address: s.address,
            role: roleOf(i),
            balanceEth: ethers.formatEther(await ethers.provider.getBalance(s.address)),
          })),
        ),
      };
      if (!session.contract) return base;
      const c = await getContract();
      const phase = Number(await c.phase());
      const revealed = phase >= 3 && phase !== 7;
      const pending: Record<string, string> = {};
      for (const s of signers.slice(0, 5)) {
        const p = await c.pendingReturns(s.address);
        if (p > 0n) pending[s.address] = ethers.formatEther(p);
      }
      return {
        ...base,
        phase,
        phaseName: PHASES[phase],
        buyer: await c.buyer(),
        arbiter: await c.arbiter(),
        maxBudgetGwei: await c.maxBudget(),
        floorPriceGwei: await c.floorPrice(),
        bidDeadline: await c.bidDeadline(),
        fixedDepositEth: ethers.formatEther(await c.fixedDeposit()),
        performanceBondRateBp: await c.performanceBondRate(),
        revealTimeout: await c.revealTimeout(),
        contractingWindow: await c.contractingWindow(),
        deliveryWindow: await c.deliveryWindow(),
        finalizedAt: await c.finalizedAt(),
        revealedAt: await c.revealedAt(),
        contractedAt: await c.contractedAt(),
        bidCount: await c.bidCount(),
        maxBids: await c.MAX_BIDS(),
        winner: revealed ? await c.winner() : null,
        winningPriceGwei: revealed ? await c.winningPrice() : null,
        performanceBondEth: revealed ? ethers.formatEther(await c.performanceBond()) : null,
        escrowEth: ethers.formatEther(await ethers.provider.getBalance(session.contract)),
        pendingReturns: pending,
      };
    };

    const actions: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
      attach: async (body) => {
        session.contract = ethers.getAddress(String(body.contract));
        session.log = [];
        session.decryptLatencyMs = null;
        session.lastTally = null;
        return { contract: session.contract };
      },
      notice: async (body) => {
        const budget = BigInt(String(body.budgetGwei ?? "10000"));
        const now = (await ethers.provider.getBlock("latest"))!.timestamp;
        const factory = await ethers.getContractFactory("SealedProcurement", signers[0]);
        const contract = await factory.deploy(
          signers[1].address,
          budget,
          BigInt(String(body.floorGwei ?? "0")),
          now + parseInt(String(body.bidWindowSec ?? "900")),
          ethers.parseEther(String(body.depositEth ?? "0.001")),
          BigInt(String(body.rateBp ?? "1000")),
          parseInt(String(body.revealTimeoutSec ?? "86400")),
          parseInt(String(body.contractingSec ?? "86400")),
          parseInt(String(body.deliverySec ?? "86400")),
          { value: budget * 1_000_000_000n },
        );
        const receipt = (await contract.deploymentTransaction()!.wait())!;
        session.contract = await contract.getAddress();
        session.log = [
          {
            step: "deploy (notice)",
            txHash: receipt.hash,
            gasUsed: receipt.gasUsed.toString(),
            feeEth: ethers.formatEther(receipt.gasUsed * receipt.gasPrice),
            wallMs: 0,
            time: new Date().toISOString(),
          },
        ];
        session.decryptLatencyMs = null;
        session.lastTally = null;
        return { contract: session.contract };
      },
      bid: async (body) => {
        const signer = parseInt(String(body.signer ?? "2"));
        const price = BigInt(String(body.priceGwei));
        const c = await getContract(signer);
        const { payload, proposalHash, key } = encryptProposal(
          Buffer.from(String(body.proposalText ?? `proposal from signer ${signer}`)),
        );
        const cid = await uploadToIpfs(payload, { name: `dashboard-proposal-${signer}.enc` });
        const enc = await fhevm.createEncryptedInput(session.contract!, signers[signer].address).add64(price).encrypt();
        const entry = await record(
          `submitBid (${roleOf(signer)})`,
          c.submitBid(enc.handles[0], enc.inputProof, proposalHash, cid, { value: await c.fixedDeposit() }),
        );
        // The AES key stays with the bidder off-chain (ADR-016); shown so the demo can hand it over on win.
        return { ...entry, cid, proposalHash, aesKey: key.toString("hex") };
      },
      finalize: async () => record("finalize", (await getContract()).finalize()),
      reveal: async () => {
        const c = await getContract();
        const started = Date.now();
        const tally = await fetchDecryptedTally(fhevm, c);
        session.decryptLatencyMs = Date.now() - started;
        session.lastTally = { clearPrice: tally.clearPrice.toString(), clearIdx: tally.clearIdx.toString() };
        const failed = tally.clearIdx === IDX_SENTINEL;
        const entry = await record(
          failed ? "reveal (failed tender)" : "reveal",
          c.reveal(tally.clearPrice, tally.clearIdx, tally.proof),
        );
        return { ...entry, failed, decryptLatencyMs: session.decryptLatencyMs };
      },
      abort: async () => record("abortReveal", (await getContract()).abortReveal()),
      bond: async () => {
        const c = await getContract();
        const winner = await c.winner();
        const idx = signers.findIndex((s) => s.address === winner);
        if (idx < 0) throw new Error(`winner ${winner} is not a dashboard signer`);
        const topUp = (await c.performanceBond()) - (await c.fixedDeposit());
        const cw = await getContract(idx);
        return record(`depositPerformanceBond (${roleOf(idx)})`, cw.depositPerformanceBond({ value: topUp }));
      },
      inspect: async (body) => {
        const signer = parseInt(String(body.signer ?? "0"));
        const approve = body.approve === true || body.approve === "true";
        const c = await getContract(signer);
        return record(
          `submitInspection ${approve ? "approve" : "reject"} (${roleOf(signer)})`,
          c.submitInspection(approve),
        );
      },
      settle: async () => record("settle", (await getContract()).settle()),
      forfeit: async () => record("forfeit", (await getContract()).forfeit()),
      withdraw: async (body) => {
        const signer = parseInt(String(body.signer ?? "0"));
        const c = await getContract(signer);
        return record(`withdraw (${roleOf(signer)})`, c.withdraw());
      },
      "advance-time": async (body) => {
        if (!isMock) throw new Error("time travel only works on the localhost mock");
        const target = parseInt(String(body.to));
        await network.provider.send("evm_setNextBlockTimestamp", [target + 1]);
        await network.provider.send("evm_mine", []);
        return { chainTime: target + 1 };
      },
    };

    const html = readFileSync(join(__dirname, "..", "web", "dashboard.html"));
    const server = createServer((req, res) => {
      void (async () => {
        try {
          const url = new URL(req.url ?? "/", "http://localhost");
          if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end(html);
          } else if (req.method === "GET" && url.pathname === "/api/state") {
            json(res, 200, await state());
          } else if (req.method === "POST" && url.pathname.startsWith("/api/")) {
            const action = actions[url.pathname.slice("/api/".length)];
            if (!action) return json(res, 404, { error: `unknown action ${url.pathname}` });
            json(res, 200, await action(await readBody(req)));
          } else {
            json(res, 404, { error: "not found" });
          }
        } catch (e) {
          json(res, 400, { error: (e as Error).message });
        }
      })();
    });

    const port = parseInt(String(args.port));
    await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
    console.log(`dashboard: http://127.0.0.1:${port} (network=${network.name}, mock=${isMock})`);
    console.log("roles: signer 0 buyer / 1 arbiter / 2-4 bidders — server signs locally, do not expose this port");
    await new Promise(() => undefined); // serve until Ctrl-C
  });
