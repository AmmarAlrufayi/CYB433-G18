# CYB433 - Academic Credentials Registry

Ethereum smart contract for issuing, verifying and revoking university credentials without storing personal data on-chain.
Course: CYB433 - Blockchain Technologies, Taibah University. Use case 1 - Academic Credentials Registry.

## Group members (Group 18)
| Name | Student ID |
|------|------------|
| Hussam Naji Alharbi | 4400494 |
| Abdulrahman suleiman alrdaddi | 4403962|
| Ammar musayed Alrufayi | 4400537 |
| | |
| | |
| | |

## Deployment (Sepolia)
- Contract address: `0xf41877E59f09403F98f2C47935023F0147A92e4e`
- Etherscan (verified): https://sepolia.etherscan.io/address/0xf41877E59f09403F98f2C47935023F0147A92e4e#code

## How it works
- **Roles:** Admin (registrar: manages issuers, can revoke any credential), Issuer (college: issues / extends / revokes its own credentials), Public (verify only).
- **Privacy:** only `keccak256(data + random salt)` is stored; names, IDs and grades stay off-chain.
- **Lifecycle:** `None -> Valid -> Revoked`. Expiry and issuer de-authorisation are checked in `verifyCredential`.
- **Admin key safety:** OpenZeppelin `AccessControlDefaultAdminRules` (two-step admin transfer with a 1-day delay).

## Run locally
```bash
npm install
npm test                     # 28 unit tests
npm run coverage             # npx hardhat coverage (100% lines)
REPORT_GAS=true npx hardhat test   # gas report
pip install slither-analyzer && slither .   # static analysis
