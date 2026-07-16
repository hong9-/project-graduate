import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

/**
 * Deploys a SealedProcurement demo tender with the full budget escrowed
 * (constructor payable, ADR-013). Every tender is its own contract instance,
 * so day-to-day notices go through `npx hardhat procurement:notice`
 * (tasks/procurement.ts); this script exists for hardhat-deploy artifact
 * tracking and one-shot testnet setups.
 *
 * Budget/floor are uint64 amounts in GWEI (ADR-019). All knobs are
 * env-overridable, e.g. BUDGET_GWEI=20000 DEPOSIT_ETH=0.001 npm run deploy:sepolia
 */
const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;
  const signers = await hre.ethers.getSigners();

  const budget = BigInt(process.env.BUDGET_GWEI ?? "10000");
  const floor = BigInt(process.env.FLOOR_GWEI ?? "0");
  const deposit = hre.ethers.parseEther(process.env.DEPOSIT_ETH ?? "0.001");
  const bondRate = BigInt(process.env.BOND_RATE_BP ?? "1000");
  const now = (await hre.ethers.provider.getBlock("latest"))!.timestamp;
  const bidDeadline = BigInt(now) + BigInt(process.env.BID_WINDOW_SEC ?? "3600");
  const revealTimeout = BigInt(process.env.REVEAL_TIMEOUT_SEC ?? "86400");
  const contractingWindow = BigInt(process.env.CONTRACTING_SEC ?? "86400");
  const deliveryWindow = BigInt(process.env.DELIVERY_SEC ?? "86400");
  const arbiter = process.env.ARBITER ?? signers[1].address;

  const deployed = await deploy("SealedProcurement", {
    from: deployer,
    args: [arbiter, budget, floor, bidDeadline, deposit, bondRate, revealTimeout, contractingWindow, deliveryWindow],
    value: (budget * 1_000_000_000n).toString(), // gwei -> wei, full escrow
    log: true,
  });

  console.log(`SealedProcurement: ${deployed.address}`);
  console.log(`  buyer=${deployer} arbiter=${arbiter}`);
  console.log(`  budget=${budget} gwei (floor ${floor}), deposit=${hre.ethers.formatEther(deposit)} ETH`);
  console.log(`  bid deadline=${new Date(Number(bidDeadline) * 1000).toISOString()}`);
};
export default func;
func.id = "deploy_sealedProcurement"; // id required to prevent reexecution
func.tags = ["SealedProcurement"];
