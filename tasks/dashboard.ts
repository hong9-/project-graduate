import type { BaseContract, EventLog } from "ethers";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { createServer, IncomingMessage, ServerResponse } from "http";
import { dirname, extname, join, normalize } from "path";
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

interface BidRecord {
  slot: number; // 1-based bidder slot (signer index = slot + 1)
  address: string;
  cid: string;
  proposalHash: string;
  fileName: string | null;
  txHash: string;
  time: string;
}

/** Per-contract session state — switching notices must not wipe another notice's records. */
interface ContractSession {
  log: TxLogEntry[];
  decryptLatencyMs: number | null;
  lastTally: { clearPrice: string; clearIdx: string } | null;
  bidderCount: number;
  bids: BidRecord[];
}

/** Registry entry persisted to deployments/dashboard-registry.<network>.json. */
interface NoticeRecord {
  address: string;
  createdAt: string;
  budgetGwei: string;
  bidderCount: number;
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

    const maxBidderSlots = Math.min(signers.length - 2, 18); // signers 0/1 are buyer/arbiter; MAX_BIDS caps at 20

    // Notice registry: survives server restarts so previously opened notices stay listed.
    // On the localhost mock a node restart wipes the chain but not this file — stale
    // entries are reported with missing=true and can be removed via the forget action.
    const registryPath = join(__dirname, "..", "deployments", `dashboard-registry.${network.name}.json`);
    const loadRegistry = (): NoticeRecord[] => {
      try {
        return JSON.parse(readFileSync(registryPath, "utf8")) as NoticeRecord[];
      } catch {
        return [];
      }
    };
    let registry = loadRegistry();
    const saveRegistry = (): void => {
      mkdirSync(dirname(registryPath), { recursive: true });
      writeFileSync(registryPath, JSON.stringify(registry, null, 2));
    };
    const registerNotice = (rec: NoticeRecord): void => {
      registry = [rec, ...registry.filter((r) => r.address !== rec.address)];
      saveRegistry();
    };

    const sessions = new Map<string, ContractSession>();
    let activeContract: string | null = null;
    const sessionFor = (addr: string): ContractSession => {
      let s = sessions.get(addr);
      if (!s) {
        s = { log: [], decryptLatencyMs: null, lastTally: null, bidderCount: 3, bids: [] };
        sessions.set(addr, s);
      }
      return s;
    };
    const active = (): ContractSession => {
      if (!activeContract) throw new Error("no contract attached — deploy a notice or attach an address first");
      return sessionFor(activeContract);
    };

    const parseBidderCount = (raw: unknown): number => {
      const n = parseInt(String(raw));
      if (!Number.isInteger(n) || n < 1 || n > maxBidderSlots) {
        throw new Error(`bidderCount must be an integer between 1 and ${maxBidderSlots}`);
      }
      return n;
    };

    const getContract = async (signer = 0) => {
      if (!activeContract) throw new Error("no contract attached — deploy a notice or attach an address first");
      return ethers.getContractAt("SealedProcurement", activeContract, signers[signer]);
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
      active().log.push(entry);
      console.log(`  ${step}: ${receipt.gasUsed} gas (${tx.hash})`);
      return entry;
    };

    const state = async (): Promise<Record<string, unknown>> => {
      const block = await ethers.provider.getBlock("latest");
      const cur = activeContract ? sessionFor(activeContract) : null;
      const participantCount = 2 + (cur?.bidderCount ?? 3);
      const base = {
        network: network.name,
        chainId: network.config.chainId,
        mock: isMock,
        chainTime: block!.timestamp,
        contract: activeContract,
        log: cur?.log ?? [],
        decryptLatencyMs: cur?.decryptLatencyMs ?? null,
        lastTally: cur?.lastTally ?? null,
        bidderCount: cur?.bidderCount ?? 3,
        maxBidderSlots,
        bids: cur?.bids ?? [],
        noticeCount: registry.length,
        signers: await Promise.all(
          signers.slice(0, participantCount).map(async (s, i) => ({
            index: i,
            address: s.address,
            role: roleOf(i),
            balanceEth: ethers.formatEther(await ethers.provider.getBalance(s.address)),
          })),
        ),
      };
      if (!activeContract) return base;
      const c = await getContract();
      const phase = Number(await c.phase());
      const revealed = phase >= 3 && phase !== 7;
      const pending: Record<string, string> = {};
      for (const s of signers.slice(0, participantCount)) {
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
        escrowEth: ethers.formatEther(await ethers.provider.getBalance(activeContract)),
        pendingReturns: pending,
      };
    };

    // On-chain event history — unlike session.log this survives server restarts and
    // covers CLI-driven transactions too; it is what the chain itself remembers.
    const events = async (): Promise<{ events: unknown[] }> => {
      if (!activeContract) return { events: [] };
      // typechain's queryFilter typing rejects the "*" catch-all ethers supports at runtime
      const c = (await getContract()) as unknown as BaseContract;
      const latest = await ethers.provider.getBlockNumber();
      let logs;
      try {
        logs = await c.queryFilter("*", 0, latest);
      } catch {
        // public RPCs cap eth_getLogs ranges — fall back to ~1 week of sepolia blocks
        logs = await c.queryFilter("*", Math.max(0, latest - 45000), latest);
      }
      const stamps = new Map<number, number>();
      const out: unknown[] = [];
      for (const l of logs) {
        if (!stamps.has(l.blockNumber)) {
          const b = await ethers.provider.getBlock(l.blockNumber);
          stamps.set(l.blockNumber, b?.timestamp ?? 0);
        }
        const named: Record<string, unknown> = {};
        if ("fragment" in l && l.fragment) {
          l.fragment.inputs.forEach((inp, i) => {
            named[inp.name || `arg${i}`] = (l as EventLog).args[i];
          });
        }
        out.push({
          name: "eventName" in l ? l.eventName : "unknown",
          args: named,
          blockNumber: l.blockNumber,
          txHash: l.transactionHash,
          timestamp: stamps.get(l.blockNumber),
        });
      }
      return { events: out };
    };

    // Registry listing enriched with live chain data. Entries whose contract has no
    // code (mock node restarted, or wrong network) are flagged missing instead of failing.
    const notices = async (): Promise<Record<string, unknown>> => {
      const out: Record<string, unknown>[] = [];
      for (const r of registry) {
        const item: Record<string, unknown> = { ...r, active: activeContract === r.address };
        try {
          if ((await ethers.provider.getCode(r.address)) === "0x") throw new Error("no code at address");
          const c = await ethers.getContractAt("SealedProcurement", r.address);
          const phase = Number(await c.phase());
          item.phase = phase;
          item.phaseName = PHASES[phase];
          item.bidCount = await c.bidCount();
          item.bidDeadline = await c.bidDeadline();
          item.maxBudgetGwei = await c.maxBudget();
          item.escrowEth = ethers.formatEther(await ethers.provider.getBalance(r.address));
        } catch {
          item.missing = true;
        }
        out.push(item);
      }
      return { notices: out, chainTime: (await ethers.provider.getBlock("latest"))!.timestamp };
    };

    const actions: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
      attach: async (body) => {
        const addr = ethers.getAddress(String(body.contract));
        activeContract = addr;
        const s = sessionFor(addr);
        if (body.bidderCount !== undefined) s.bidderCount = parseBidderCount(body.bidderCount);
        if (!registry.some((r) => r.address === addr)) {
          let budgetGwei = "0";
          try {
            budgetGwei = String(await (await ethers.getContractAt("SealedProcurement", addr)).maxBudget());
          } catch {
            // not a SealedProcurement (or chain reset) — register anyway, list marks it missing
          }
          registerNotice({
            address: addr,
            createdAt: new Date().toISOString(),
            budgetGwei,
            bidderCount: s.bidderCount,
          });
        }
        return { contract: addr };
      },
      forget: async (body) => {
        const addr = ethers.getAddress(String(body.contract));
        registry = registry.filter((r) => r.address !== addr);
        saveRegistry();
        sessions.delete(addr);
        if (activeContract === addr) activeContract = null;
        return { removed: addr };
      },
      notice: async (body) => {
        const bidderCount = body.bidderCount !== undefined ? parseBidderCount(body.bidderCount) : 3;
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
        const addr = await contract.getAddress();
        activeContract = addr;
        sessions.set(addr, {
          log: [
            {
              step: "deploy (notice)",
              txHash: receipt.hash,
              gasUsed: receipt.gasUsed.toString(),
              feeEth: ethers.formatEther(receipt.gasUsed * receipt.gasPrice),
              wallMs: 0,
              time: new Date().toISOString(),
            },
          ],
          decryptLatencyMs: null,
          lastTally: null,
          bidderCount,
          bids: [],
        });
        registerNotice({
          address: addr,
          createdAt: new Date().toISOString(),
          budgetGwei: budget.toString(),
          bidderCount,
        });
        return { contract: addr };
      },
      bid: async (body) => {
        const cur = active();
        // React app sends a 1-based bidder slot; the legacy page still sends a raw signer index.
        const slot = body.slot !== undefined ? parseInt(String(body.slot)) : parseInt(String(body.signer ?? "2")) - 1;
        if (!Number.isInteger(slot) || slot < 1 || slot > cur.bidderCount) {
          throw new Error(`slot must be between 1 and ${cur.bidderCount}`);
        }
        if (cur.bids.some((b) => b.slot === slot)) throw new Error(`bidder ${slot} already submitted a bid`);
        const signer = slot + 1;
        const price = BigInt(String(body.priceGwei));
        const c = await getContract(signer);
        const content =
          typeof body.fileBase64 === "string" && body.fileBase64.length > 0
            ? Buffer.from(body.fileBase64, "base64")
            : Buffer.from(String(body.proposalText ?? `proposal from signer ${signer}`));
        const { payload, proposalHash, key } = encryptProposal(content);
        const cid = await uploadToIpfs(payload, { name: `dashboard-proposal-${signer}.enc` });
        const enc = await fhevm.createEncryptedInput(activeContract!, signers[signer].address).add64(price).encrypt();
        const entry = await record(
          `submitBid (${roleOf(signer)})`,
          c.submitBid(enc.handles[0], enc.inputProof, proposalHash, cid, { value: await c.fixedDeposit() }),
        );
        cur.bids.push({
          slot,
          address: signers[signer].address,
          cid,
          proposalHash,
          fileName: typeof body.fileName === "string" ? body.fileName : null,
          txHash: entry.txHash,
          time: entry.time,
        });
        // The AES key stays with the bidder off-chain (ADR-016); shown so the demo can hand it over on win.
        return { ...entry, slot, cid, proposalHash, aesKey: key.toString("hex") };
      },
      finalize: async () => record("finalize", (await getContract()).finalize()),
      reveal: async () => {
        const cur = active();
        const c = await getContract();
        const started = Date.now();
        const tally = await fetchDecryptedTally(fhevm, c);
        cur.decryptLatencyMs = Date.now() - started;
        cur.lastTally = { clearPrice: tally.clearPrice.toString(), clearIdx: tally.clearIdx.toString() };
        const failed = tally.clearIdx === IDX_SENTINEL;
        const entry = await record(
          failed ? "reveal (failed tender)" : "reveal",
          c.reveal(tally.clearPrice, tally.clearIdx, tally.proof),
        );
        return { ...entry, failed, decryptLatencyMs: cur.decryptLatencyMs };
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

    // Legacy single-page console stays served until the React app is signed off.
    const legacyHtml = readFileSync(join(__dirname, "..", "web", "dashboard.html"));
    const distDir = join(__dirname, "..", "webapp", "dist");
    const MIME: Record<string, string> = {
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript",
      ".css": "text/css",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".ico": "image/x-icon",
      ".json": "application/json",
      ".map": "application/json",
      ".woff2": "font/woff2",
    };
    const sendFile = (res: ServerResponse, file: string): void => {
      res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" });
      res.end(readFileSync(file));
    };
    const serveWebapp = (res: ServerResponse, pathname: string): boolean => {
      const file = normalize(join(distDir, pathname === "/" ? "index.html" : pathname.slice(1)));
      if (file.startsWith(distDir) && existsSync(file) && statSync(file).isFile()) {
        sendFile(res, file);
        return true;
      }
      // SPA fallback: client-side routes (/buyer, /bidder/0x...) resolve to index.html.
      const index = join(distDir, "index.html");
      if (extname(pathname) === "" && existsSync(index)) {
        sendFile(res, index);
        return true;
      }
      return false;
    };

    const server = createServer((req, res) => {
      void (async () => {
        try {
          const url = new URL(req.url ?? "/", "http://localhost");
          if (req.method === "GET" && url.pathname === "/legacy") {
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end(legacyHtml);
          } else if (req.method === "GET" && url.pathname === "/api/state") {
            json(res, 200, await state());
          } else if (req.method === "GET" && url.pathname === "/api/events") {
            json(res, 200, await events());
          } else if (req.method === "GET" && url.pathname === "/api/notices") {
            json(res, 200, await notices());
          } else if (req.method === "POST" && url.pathname.startsWith("/api/")) {
            const action = actions[url.pathname.slice("/api/".length)];
            if (!action) return json(res, 404, { error: `unknown action ${url.pathname}` });
            json(res, 200, await action(await readBody(req)));
          } else if (req.method === "GET" && serveWebapp(res, url.pathname)) {
            // handled by the React build (webapp/dist)
          } else if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end(legacyHtml); // no React build yet — fall back to the legacy console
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
    console.log(`  react app: / (requires webapp/dist — run \`npm run build\` in webapp/), legacy console: /legacy`);
    console.log(
      `roles: signer 0 buyer / 1 arbiter / 2..N bidders (bidderCount set per notice, max ${maxBidderSlots}) — server signs locally, do not expose this port`,
    );
    await new Promise(() => undefined); // serve until Ctrl-C
  });
