const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const DAY = 24 * 60 * 60;
const hashOf = (text) => ethers.keccak256(ethers.toUtf8Bytes(text));
const Status = { None: 0, Valid: 1, Revoked: 2 };

describe("CredentialRegistry", function () {
  async function deployFixture() {
    const [admin, issuer, issuer2, outsider, newAdmin] = await ethers.getSigners();
    const Registry = await ethers.getContractFactory("CredentialRegistry");
    const registry = await Registry.deploy(DAY, admin.address);
    await registry.waitForDeployment();
    await registry.connect(admin).addIssuer(issuer.address, "Taibah University - College of CS");
    const ISSUER_ROLE = await registry.ISSUER_ROLE();
    const h1 = hashOf("student-1|BSc Cybersecurity|2026|salt-abc");
    const h2 = hashOf("student-2|BSc Cybersecurity|2026|salt-def");
    return { registry, admin, issuer, issuer2, outsider, newAdmin, ISSUER_ROLE, h1, h2 };
  }

  async function issuedFixture() {
    const base = await deployFixture();
    const expiry = (await time.latest()) + 365 * DAY;
    await base.registry.connect(base.issuer).issueCredential(base.h1, expiry);
    return { ...base, expiry };
  }

  describe("Deployment & issuer management", function () {
    it("sets the deployer-provided admin and the admin delay", async function () {
      const { registry, admin } = await loadFixture(deployFixture);
      expect(await registry.defaultAdmin()).to.equal(admin.address);
      expect(await registry.defaultAdminDelay()).to.equal(DAY);
    });

    it("admin can add an issuer and an event is emitted", async function () {
      const { registry, admin, issuer2, ISSUER_ROLE } = await loadFixture(deployFixture);
      await expect(registry.connect(admin).addIssuer(issuer2.address, "Faculty of Medicine"))
        .to.emit(registry, "IssuerAdded")
        .withArgs(issuer2.address, "Faculty of Medicine");
      expect(await registry.hasRole(ISSUER_ROLE, issuer2.address)).to.equal(true);
    });

    it("rejects addIssuer from a non-admin", async function () {
      const { registry, outsider, issuer2 } = await loadFixture(deployFixture);
      await expect(registry.connect(outsider).addIssuer(issuer2.address, "X")).to.be.revertedWithCustomError(registry, "NotAdmin");
    });

    it("rejects addIssuer for the zero address", async function () {
      const { registry, admin } = await loadFixture(deployFixture);
      await expect(registry.connect(admin).addIssuer(ethers.ZeroAddress, "X")).to.be.revertedWithCustomError(registry, "ZeroAddress");
    });

    it("rejects adding the same issuer twice", async function () {
      const { registry, admin, issuer } = await loadFixture(deployFixture);
      await expect(registry.connect(admin).addIssuer(issuer.address, "X")).to.be.revertedWithCustomError(registry, "AlreadyIssuer");
    });

    it("admin can remove an issuer and an event is emitted", async function () {
      const { registry, admin, issuer, ISSUER_ROLE } = await loadFixture(deployFixture);
      await expect(registry.connect(admin).removeIssuer(issuer.address))
        .to.emit(registry, "IssuerRemoved")
        .withArgs(issuer.address);
      expect(await registry.hasRole(ISSUER_ROLE, issuer.address)).to.equal(false);
    });

    it("rejects removeIssuer from a non-admin and for a non-issuer", async function () {
      const { registry, admin, issuer, outsider } = await loadFixture(deployFixture);
      await expect(registry.connect(outsider).removeIssuer(issuer.address)).to.be.revertedWithCustomError(registry, "NotAdmin");
      await expect(registry.connect(admin).removeIssuer(outsider.address)).to.be.revertedWithCustomError(registry, "NotAnIssuer");
    });
  });

  describe("Issuing credentials", function () {
    it("an issuer can issue a credential and the record is stored", async function () {
      const { registry, issuer, h1 } = await loadFixture(deployFixture);
      const expiry = (await time.latest()) + 100 * DAY;
      await expect(registry.connect(issuer).issueCredential(h1, expiry))
        .to.emit(registry, "CredentialIssued")
        .withArgs(h1, issuer.address, expiry);
      const c = await registry.credentials(h1);
      expect(c.issuer).to.equal(issuer.address);
      expect(c.status).to.equal(Status.Valid);
      expect(c.expiresAt).to.equal(expiry);
      expect(await registry.totalIssued()).to.equal(1);
    });

    it("allows a credential with no expiry (0)", async function () {
      const { registry, issuer, h1 } = await loadFixture(deployFixture);
      await registry.connect(issuer).issueCredential(h1, 0);
      const [valid] = await registry.verifyCredential(h1);
      expect(valid).to.equal(true);
    });

    it("rejects issuing from a non-issuer (including the admin)", async function () {
      const { registry, outsider, admin, h1 } = await loadFixture(deployFixture);
      await expect(registry.connect(outsider).issueCredential(h1, 0)).to.be.revertedWithCustomError(registry, "NotIssuer");
      await expect(registry.connect(admin).issueCredential(h1, 0)).to.be.revertedWithCustomError(registry, "NotIssuer");
    });

    it("rejects an empty hash", async function () {
      const { registry, issuer } = await loadFixture(deployFixture);
      await expect(registry.connect(issuer).issueCredential(ethers.ZeroHash, 0)).to.be.revertedWithCustomError(registry, "EmptyHash");
    });

    it("rejects a duplicate credential hash", async function () {
      const { registry, issuer, h1 } = await loadFixture(issuedFixture);
      await expect(registry.connect(issuer).issueCredential(h1, 0)).to.be.revertedWithCustomError(registry, "AlreadyExists");
    });

    it("rejects an expiry date in the past", async function () {
      const { registry, issuer, h1 } = await loadFixture(deployFixture);
      const past = (await time.latest()) - 10;
      await expect(registry.connect(issuer).issueCredential(h1, past)).to.be.revertedWithCustomError(registry, "BadExpiry");
    });
  });

  describe("Verification", function () {
    it("returns valid for a fresh credential", async function () {
      const { registry, issuer, h1, expiry } = await loadFixture(issuedFixture);
      const [valid, status, who, exp] = await registry.verifyCredential(h1);
      expect(valid).to.equal(true);
      expect(status).to.equal(Status.Valid);
      expect(who).to.equal(issuer.address);
      expect(exp).to.equal(expiry);
    });

    it("returns invalid / None for an unknown hash", async function () {
      const { registry, h2 } = await loadFixture(deployFixture);
      const [valid, status] = await registry.verifyCredential(h2);
      expect(valid).to.equal(false);
      expect(status).to.equal(Status.None);
    });

    it("becomes invalid after the expiry time passes", async function () {
      const { registry, h1, expiry } = await loadFixture(issuedFixture);
      await time.increaseTo(expiry + 1);
      const [valid, status] = await registry.verifyCredential(h1);
      expect(valid).to.equal(false);
      expect(status).to.equal(Status.Valid); // stored status unchanged, only time-expired
    });

    it("becomes invalid when the issuer is de-authorised, and valid again if re-added", async function () {
      const { registry, admin, issuer, h1 } = await loadFixture(issuedFixture);
      await registry.connect(admin).removeIssuer(issuer.address);
      expect((await registry.verifyCredential(h1))[0]).to.equal(false);
      await registry.connect(admin).addIssuer(issuer.address, "Re-authorised");
      expect((await registry.verifyCredential(h1))[0]).to.equal(true);
    });
  });

  describe("Revocation", function () {
    it("the issuing issuer can revoke and the event carries the reason hash", async function () {
      const { registry, issuer, h1 } = await loadFixture(issuedFixture);
      const reason = hashOf("fraud: forged documents");
      await expect(registry.connect(issuer).revokeCredential(h1, reason))
        .to.emit(registry, "CredentialRevoked")
        .withArgs(h1, issuer.address, reason);
      const [valid, status] = await registry.verifyCredential(h1);
      expect(valid).to.equal(false);
      expect(status).to.equal(Status.Revoked);
      expect(await registry.totalRevoked()).to.equal(1);
    });

    it("the admin can revoke any credential", async function () {
      const { registry, admin, h1 } = await loadFixture(issuedFixture);
      await registry.connect(admin).revokeCredential(h1, hashOf("dispute"));
      expect((await registry.credentials(h1)).status).to.equal(Status.Revoked);
    });

    it("rejects revocation by an outsider or by a different issuer", async function () {
      const { registry, admin, issuer2, outsider, h1 } = await loadFixture(issuedFixture);
      await registry.connect(admin).addIssuer(issuer2.address, "Other faculty");
      await expect(registry.connect(outsider).revokeCredential(h1, ethers.ZeroHash)).to.be.revertedWithCustomError(registry, "NotAuthorised");
      await expect(registry.connect(issuer2).revokeCredential(h1, ethers.ZeroHash)).to.be.revertedWithCustomError(registry, "NotAuthorised");
    });

    it("rejects revoking an unknown credential", async function () {
      const { registry, admin, h2 } = await loadFixture(deployFixture);
      await expect(registry.connect(admin).revokeCredential(h2, ethers.ZeroHash)).to.be.revertedWithCustomError(registry, "CredentialNotFound");
    });

    it("rejects revoking twice (invalid state transition)", async function () {
      const { registry, issuer, h1 } = await loadFixture(issuedFixture);
      await registry.connect(issuer).revokeCredential(h1, ethers.ZeroHash);
      await expect(registry.connect(issuer).revokeCredential(h1, ethers.ZeroHash)).to.be.revertedWithCustomError(registry, "AlreadyRevoked");
    });

    it("a removed issuer cannot revoke, but the admin still can", async function () {
      const { registry, admin, issuer, h1 } = await loadFixture(issuedFixture);
      await registry.connect(admin).removeIssuer(issuer.address);
      await expect(registry.connect(issuer).revokeCredential(h1, ethers.ZeroHash)).to.be.revertedWithCustomError(registry, "NotAuthorised");
      await registry.connect(admin).revokeCredential(h1, ethers.ZeroHash);
      expect((await registry.credentials(h1)).status).to.equal(Status.Revoked);
    });
  });

  describe("Extending expiry (renewal)", function () {
    it("the issuer can extend the expiry and the credential is valid again after it lapsed", async function () {
      const { registry, issuer, h1, expiry } = await loadFixture(issuedFixture);
      await time.increaseTo(expiry + 10);
      expect((await registry.verifyCredential(h1))[0]).to.equal(false);
      const newExpiry = expiry + 365 * DAY;
      await expect(registry.connect(issuer).extendExpiry(h1, newExpiry))
        .to.emit(registry, "CredentialExpiryExtended")
        .withArgs(h1, newExpiry);
      expect((await registry.verifyCredential(h1))[0]).to.equal(true);
    });

    it("rejects extension by someone who is not the issuing issuer", async function () {
      const { registry, admin, issuer2, outsider, h1, expiry } = await loadFixture(issuedFixture);
      await registry.connect(admin).addIssuer(issuer2.address, "Other faculty");
      await expect(registry.connect(issuer2).extendExpiry(h1, expiry + DAY)).to.be.revertedWithCustomError(registry, "NotCredentialIssuer");
      await expect(registry.connect(outsider).extendExpiry(h1, expiry + DAY)).to.be.revertedWithCustomError(registry, "NotCredentialIssuer");
    });

    it("rejects extension of an unknown credential, a revoked one, a non-expiring one, or a non-later date", async function () {
      const { registry, issuer, h1, h2, expiry } = await loadFixture(issuedFixture);
      await expect(registry.connect(issuer).extendExpiry(h2, expiry + DAY)).to.be.revertedWithCustomError(registry, "CredentialNotFound");
      await expect(registry.connect(issuer).extendExpiry(h1, expiry)).to.be.revertedWithCustomError(registry, "NotLater");

      await registry.connect(issuer).issueCredential(h2, 0);
      await expect(registry.connect(issuer).extendExpiry(h2, expiry)).to.be.revertedWithCustomError(registry, "NoExpirySet");

      await registry.connect(issuer).revokeCredential(h1, ethers.ZeroHash);
      await expect(registry.connect(issuer).extendExpiry(h1, expiry + DAY)).to.be.revertedWithCustomError(registry, "NotValid");
    });

    it("rejects extension by an issuer whose role was removed", async function () {
      const { registry, admin, issuer, h1, expiry } = await loadFixture(issuedFixture);
      await registry.connect(admin).removeIssuer(issuer.address);
      await expect(registry.connect(issuer).extendExpiry(h1, expiry + DAY)).to.be.revertedWithCustomError(registry, "IssuerNotActive");
    });
  });

  describe("Admin key rotation (delayed, two-step)", function () {
    it("transfers admin only after the delay and the old admin loses power", async function () {
      const { registry, admin, newAdmin, issuer2 } = await loadFixture(deployFixture);
      await registry.connect(admin).beginDefaultAdminTransfer(newAdmin.address);
      await expect(registry.connect(newAdmin).acceptDefaultAdminTransfer()).to.be.reverted; // delay not passed
      await time.increase(DAY + 1);
      await registry.connect(newAdmin).acceptDefaultAdminTransfer();

      expect(await registry.defaultAdmin()).to.equal(newAdmin.address);
      await registry.connect(newAdmin).addIssuer(issuer2.address, "New admin adds issuer");
      await expect(registry.connect(admin).addIssuer(issuer2.address, "Old admin")).to.be.revertedWithCustomError(registry, "NotAdmin");
    });
  });
});
