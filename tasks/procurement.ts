import { readFileSync } from "fs";
import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";

import { uploadToIpfs } from "../client/ipfs";
import { encryptProposal } from "../client/proposal";
import { fetchDecryptedTally } from "../client/reveal";

/**
 * Full procurement lifecycle from the command line, on both the local mock
 * (npx hardhat node + --network localhost) and Sepolia (--network sepolia).
 *
 *   npx hardhat --network localhost procurement:notice --budget 10000
 *   npx hardhat --network localhost procurement:bid --contract 0x.. --price 800 --proposal ./p.pdf --signer 2
 *   npx hardhat --network localhost procurement:finalize --contract 0x..
 *   npx hardhat --network localhost procurement:reveal --contract 0x..
 *   npx hardhat --network localhost procurement:bond --contract 0x.. --signer 2
 *   npx hardhat --network localhost procurement:inspect --contract 0x.. --approve true --signer 0
 *   npx hardhat --network localhost procurement:settle --contract 0x..
 *   npx hardhat --network localhost procurement:withdraw --contract 0x.. --signer 3
 *   npx hardhat --network localhost procurement:status --contract 0x..
 *
 * Prices/budget/floor are uint64 amounts in GWEI (ADR-019).
 */

const PHASES = ["Open", "Closed", "RevealPending", "Revealed", "Contracted", "Inspected", "Settled", "Failed"];

async function getContract(hre: import("hardhat/types").HardhatRuntimeEnvironment, address: string, signer: number) {
  const signers = await hre.ethers.getSigners();
  if (signer >= signers.length) throw new Error(`--signer ${signer} out of range (${signers.length} accounts)`);
  const contract = await hre.ethers.getContractAt("SealedProcurement", address, signers[signer]);
  return { contract, signer: signers[signer] };
}

task("procurement:notice", "Deploy a procurement notice (buyer escrows the full budget)")
  .addParam("budget", "Budget ceiling in gwei (uint64)")
  .addOptionalParam("floor", "Anti-dumping floor in gwei, 0 disables (ADR-008)", "0")
  .addOptionalParam("deposit", "Bid deposit in ETH", "0.5")
  .addOptionalParam("rate", "Performance bond rate in basis points (ADR-012)", "1000")
  .addOptionalParam("bidwindow", "Seconds until the bid deadline", "3600")
  .addOptionalParam("revealtimeout", "Seconds after finalize before abortReveal opens (ADR-014/017)", "86400")
  .addOptionalParam("contracting", "Contracting window seconds after reveal (ADR-017)", "86400")
  .addOptionalParam("delivery", "Delivery+inspection window seconds after contracting (ADR-015/017)", "86400")
  .addOptionalParam("arbiter", "Arbiter address (default: second account)")
  .setAction(async function (args: TaskArguments, hre) {
    const signers = await hre.ethers.getSigners();
    const arbiter = args.arbiter ?? signers[1].address;
    const budget = BigInt(args.budget);
    const now = (await hre.ethers.provider.getBlock("latest"))!.timestamp;

    const factory = await hre.ethers.getContractFactory("SealedProcurement", signers[0]);
    const contract = await factory.deploy(
      arbiter,
      budget,
      BigInt(args.floor),
      now + parseInt(args.bidwindow),
      hre.ethers.parseEther(args.deposit),
      BigInt(args.rate),
      parseInt(args.revealtimeout),
      parseInt(args.contracting),
      parseInt(args.delivery),
      { value: budget * 1_000_000_000n }, // gwei -> wei (ADR-013/019)
    );
    await contract.waitForDeployment();
    console.log(`SealedProcurement deployed: ${await contract.getAddress()}`);
    console.log(`  buyer=${signers[0].address} arbiter=${arbiter}`);
    console.log(`  budget=${budget} gwei, deposit=${args.deposit} ETH, bond rate=${args.rate} bp`);
    console.log(`  bid deadline=${new Date((now + parseInt(args.bidwindow)) * 1000).toISOString()}`);
  });

task("procurement:bid", "Encrypt a proposal + price and submit a sealed bid")
  .addParam("contract", "SealedProcurement address")
  .addParam("price", "Bid price in gwei (kept encrypted)")
  .addParam("proposal", "Path to the proposal pdf")
  .addOptionalParam("signer", "Bidder account index", "2")
  .setAction(async function (args: TaskArguments, hre) {
    await hre.fhevm.initializeCLIApi();
    const { contract, signer } = await getContract(hre, args.contract, parseInt(args.signer));

    // 1. proposal: AES-256-GCM encrypt, hash the ORIGINAL, pin the ciphertext (ADR-003)
    const original = readFileSync(args.proposal);
    const { payload, proposalHash, key } = encryptProposal(original);
    const cid = await uploadToIpfs(payload, { name: `proposal-${signer.address}.enc` });
    console.log(`proposal encrypted: hash=${proposalHash}`);
    console.log(`  cid=${cid}`);
    console.log(`  AES key (KEEP SECRET — hand to the buyer only if you win, ADR-016):`);
    console.log(`  ${key.toString("hex")}`);

    // 2. price: FHE-encrypt in gwei with the coprocessor input proof
    const enc = await hre.fhevm.createEncryptedInput(args.contract, signer.address).add64(BigInt(args.price)).encrypt();

    const tx = await contract.submitBid(enc.handles[0], enc.inputProof, proposalHash, cid, {
      value: await contract.fixedDeposit(),
    });
    const receipt = await tx.wait();
    console.log(`bid submitted by ${signer.address} (tx ${receipt?.hash}, status=${receipt?.status})`);
  });

task("procurement:finalize", "Tally all bids as an encrypted running minimum")
  .addParam("contract", "SealedProcurement address")
  .addOptionalParam("signer", "Caller account index", "0")
  .setAction(async function (args: TaskArguments, hre) {
    await hre.fhevm.initializeCLIApi();
    const { contract } = await getContract(hre, args.contract, parseInt(args.signer));
    const tx = await contract.finalize();
    const receipt = await tx.wait();
    const [priceHandle, idxHandle] = await contract.revealHandles();
    console.log(`tally finalized (tx ${receipt?.hash})`);
    console.log(`  price handle: ${priceHandle}`);
    console.log(`  index handle: ${idxHandle}`);
  });

task("procurement:reveal", "Fetch the KMS decryption + proof and reveal the winner (permissionless)")
  .addParam("contract", "SealedProcurement address")
  .addOptionalParam("signer", "Caller account index", "0")
  .setAction(async function (args: TaskArguments, hre) {
    await hre.fhevm.initializeCLIApi();
    const { contract } = await getContract(hre, args.contract, parseInt(args.signer));
    const { clearPrice, clearIdx, proof } = await fetchDecryptedTally(hre.fhevm, contract);
    const tx = await contract.reveal(clearPrice, clearIdx, proof);
    await tx.wait();
    if (clearIdx === 4294967295n) {
      console.log("failed tender: no valid bid — everyone refunded");
    } else {
      console.log(`winner: ${await contract.winner()} at ${clearPrice} gwei`);
    }
  });

task("procurement:abort", "Abort a stuck reveal after the timeout (permissionless, ADR-014/017)")
  .addParam("contract", "SealedProcurement address")
  .addOptionalParam("signer", "Caller account index", "0")
  .setAction(async function (args: TaskArguments, hre) {
    const { contract } = await getContract(hre, args.contract, parseInt(args.signer));
    const tx = await contract.abortReveal();
    await tx.wait();
    console.log("reveal aborted: failed tender, everyone refunded");
  });

task("procurement:bond", "Winner posts the performance bond (bid deposit converted, ADR-012/018)")
  .addParam("contract", "SealedProcurement address")
  .addOptionalParam("signer", "Winner account index", "2")
  .setAction(async function (args: TaskArguments, hre) {
    const { contract } = await getContract(hre, args.contract, parseInt(args.signer));
    const required = await contract.performanceBond();
    const topUp = required - (await contract.fixedDeposit());
    const tx = await contract.depositPerformanceBond({ value: topUp });
    await tx.wait();
    console.log(
      `performance bond escrowed: ${hre.ethers.formatEther(required)} ETH (top-up ${hre.ethers.formatEther(topUp)} ETH)`,
    );
    console.log("remember: deliver the proposal AES key to the buyer off-chain now (ADR-016)");
  });

task("procurement:inspect", "Record a 2-of-3 inspection vote (revocable inside the window)")
  .addParam("contract", "SealedProcurement address")
  .addParam("approve", "true or false")
  .addOptionalParam("signer", "buyer/winner/arbiter account index", "0")
  .setAction(async function (args: TaskArguments, hre) {
    const { contract, signer } = await getContract(hre, args.contract, parseInt(args.signer));
    const approve = args.approve === "true";
    const tx = await contract.submitInspection(approve);
    await tx.wait();
    console.log(
      `${signer.address} voted ${approve ? "APPROVE" : "REJECT"}; phase=${PHASES[Number(await contract.phase())]}`,
    );
  });

task("procurement:settle", "Credit payment + bond to the winner after inspection passed")
  .addParam("contract", "SealedProcurement address")
  .addOptionalParam("signer", "Caller account index", "0")
  .setAction(async function (args: TaskArguments, hre) {
    const { contract } = await getContract(hre, args.contract, parseInt(args.signer));
    const tx = await contract.settle();
    await tx.wait();
    console.log(`settled: winner ${await contract.winner()} credited`);
  });

task("procurement:forfeit", "Forfeit a defaulting winner (permissionless when conditions hold)")
  .addParam("contract", "SealedProcurement address")
  .addOptionalParam("signer", "Caller account index", "0")
  .setAction(async function (args: TaskArguments, hre) {
    const { contract } = await getContract(hre, args.contract, parseInt(args.signer));
    const tx = await contract.forfeit();
    await tx.wait();
    console.log("forfeited: payment + penalty credited to the buyer");
  });

task("procurement:withdraw", "Pull any pending refund or payout")
  .addParam("contract", "SealedProcurement address")
  .addOptionalParam("signer", "Account index", "0")
  .setAction(async function (args: TaskArguments, hre) {
    const { contract, signer } = await getContract(hre, args.contract, parseInt(args.signer));
    const pending = await contract.pendingReturns(signer.address);
    const tx = await contract.withdraw();
    await tx.wait();
    console.log(`${signer.address} withdrew ${hre.ethers.formatEther(pending)} ETH`);
  });

task("procurement:status", "Print the lifecycle state of a procurement")
  .addParam("contract", "SealedProcurement address")
  .setAction(async function (args: TaskArguments, hre) {
    const { contract } = await getContract(hre, args.contract, 0);
    const phase = Number(await contract.phase());
    console.log(`phase        : ${PHASES[phase]}`);
    console.log(`bids         : ${await contract.bidCount()} / ${await contract.MAX_BIDS()}`);
    console.log(`budget       : ${await contract.maxBudget()} gwei (floor ${await contract.floorPrice()})`);
    console.log(`bid deadline : ${new Date(Number(await contract.bidDeadline()) * 1000).toISOString()}`);
    if (phase >= 3 && phase !== 7) {
      console.log(`winner       : ${await contract.winner()} at ${await contract.winningPrice()} gwei`);
      console.log(`bond required: ${hre.ethers.formatEther(await contract.performanceBond())} ETH`);
    }
    const signers = await hre.ethers.getSigners();
    for (const s of signers.slice(0, 6)) {
      const pending = await contract.pendingReturns(s.address);
      if (pending > 0n) console.log(`pending      : ${s.address} -> ${hre.ethers.formatEther(pending)} ETH`);
    }
  });
