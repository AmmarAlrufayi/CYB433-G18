// Deploys CredentialRegistry to the network given by --network.
// Constructor args: admin transfer delay (seconds) and the initial admin (the deployer).
const hre = require("hardhat");

const ADMIN_DELAY = 24 * 60 * 60; // 1 day

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying with account:", deployer.address);

  const Registry = await hre.ethers.getContractFactory("CredentialRegistry");
  const registry = await Registry.deploy(ADMIN_DELAY, deployer.address);
  await registry.waitForDeployment();

  const address = await registry.getAddress();
  const tx = registry.deploymentTransaction();
  console.log("CredentialRegistry deployed to:", address);
  console.log("Deployment tx hash:", tx.hash);
  console.log(`Verify with:\nnpx hardhat verify --network ${hre.network.name} ${address} ${ADMIN_DELAY} ${deployer.address}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
