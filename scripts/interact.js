// Runs 4 live WRITE transactions on the deployed contract (needed for the "3 write transactions" requirement).
// Usage: CONTRACT_ADDRESS=0x... npx hardhat run scripts/interact.js --network sepolia
const hre = require("hardhat");

async function main() {
  const address = process.env.CONTRACT_ADDRESS;
  if (!address) throw new Error("Set CONTRACT_ADDRESS in your .env file");

  const [admin] = await hre.ethers.getSigners();
  const registry = await hre.ethers.getContractAt("CredentialRegistry", address, admin);
  const h = (t) => hre.ethers.keccak256(hre.ethers.toUtf8Bytes(t));

  // Course-only demo: the admin also acts as the first issuer (a second wallet is not required).
  console.log("1) addIssuer");
  let tx = await registry.addIssuer(admin.address, "Taibah University - College of CS");
  await tx.wait();
  console.log("   tx:", tx.hash);

  const credentialHash = h("demo-student|BSc Cybersecurity|2026|random-salt-123");
  const expiry = Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60;

  console.log("2) issueCredential");
  tx = await registry.issueCredential(credentialHash, expiry);
  await tx.wait();
  console.log("   tx:", tx.hash);

  console.log("3) extendExpiry");
  tx = await registry.extendExpiry(credentialHash, expiry + 365 * 24 * 60 * 60);
  await tx.wait();
  console.log("   tx:", tx.hash);

  console.log("4) revokeCredential");
  tx = await registry.revokeCredential(credentialHash, h("demo: revoked for testing"));
  await tx.wait();
  console.log("   tx:", tx.hash);

  const [valid, status] = await registry.verifyCredential(credentialHash);
  console.log("verifyCredential -> valid:", valid, "status:", status.toString(), "(2 = Revoked)");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
