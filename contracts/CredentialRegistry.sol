// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";

/// @title CredentialRegistry
/// @notice Issue, verify and revoke university credentials without storing personal data on-chain.
/// @dev Only a salted hash of the credential data is stored (the data itself stays off-chain).
///      Roles: Admin (university registrar, manages issuers, can revoke any credential),
///      Issuer (faculty/college that issues and manages its own credentials), Public (verify only).
contract CredentialRegistry is AccessControlDefaultAdminRules {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    enum Status { None, Valid, Revoked }

    /// @dev Packed into ONE storage slot: 20 + 5 + 5 + 1 = 31 bytes.
    struct Credential {
        address issuer;
        uint40 issuedAt;
        uint40 expiresAt; // 0 = never expires
        Status status;
    }

    mapping(bytes32 => Credential) public credentials;
    uint256 public totalIssued;
    uint256 public totalRevoked;

    event IssuerAdded(address indexed issuer, string institution);
    event IssuerRemoved(address indexed issuer);
    event CredentialIssued(bytes32 indexed credentialHash, address indexed issuer, uint40 expiresAt);
    event CredentialRevoked(bytes32 indexed credentialHash, address indexed by, bytes32 reasonHash);
    event CredentialExpiryExtended(bytes32 indexed credentialHash, uint40 newExpiry);

    error NotAdmin();
    error NotIssuer();
    error NotCredentialIssuer();
    error IssuerNotActive();
    error NotAuthorised();
    error ZeroAddress();
    error AlreadyIssuer();
    error NotAnIssuer();
    error EmptyHash();
    error AlreadyExists();
    error CredentialNotFound();
    error BadExpiry();
    error NotValid();
    error AlreadyRevoked();
    error NoExpirySet();
    error NotLater();

    modifier onlyAdmin() {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin();
        _;
    }

    modifier onlyIssuer() {
        if (!hasRole(ISSUER_ROLE, msg.sender)) revert NotIssuer();
        _;
    }

    modifier onlyIssuerOf(bytes32 credentialHash) {
        Credential storage c = credentials[credentialHash];
        if (c.status == Status.None) revert CredentialNotFound();
        if (c.issuer != msg.sender) revert NotCredentialIssuer();
        if (!hasRole(ISSUER_ROLE, msg.sender)) revert IssuerNotActive();
        _;
    }

    constructor(uint48 adminDelay, address admin) AccessControlDefaultAdminRules(adminDelay, admin) {}

    // ---------------------------------------------------------------- admin
    function addIssuer(address issuer, string calldata institution) external onlyAdmin {
        if (issuer == address(0)) revert ZeroAddress();
        if (!_grantRole(ISSUER_ROLE, issuer)) revert AlreadyIssuer();
        emit IssuerAdded(issuer, institution);
    }

    function removeIssuer(address issuer) external onlyAdmin {
        if (!_revokeRole(ISSUER_ROLE, issuer)) revert NotAnIssuer();
        emit IssuerRemoved(issuer);
    }

    // --------------------------------------------------------------- issuer
    function issueCredential(bytes32 credentialHash, uint40 expiresAt) external onlyIssuer {
        if (credentialHash == bytes32(0)) revert EmptyHash();
        if (credentials[credentialHash].issuer != address(0)) revert AlreadyExists();
        if (expiresAt != 0 && expiresAt <= block.timestamp) revert BadExpiry();

        credentials[credentialHash] = Credential({
            issuer: msg.sender,
            issuedAt: uint40(block.timestamp),
            expiresAt: expiresAt,
            status: Status.Valid
        });
        unchecked {
            ++totalIssued; // cannot realistically overflow a uint256
        }
        emit CredentialIssued(credentialHash, msg.sender, expiresAt);
    }

    function extendExpiry(bytes32 credentialHash, uint40 newExpiry) external onlyIssuerOf(credentialHash) {
        Credential storage c = credentials[credentialHash];
        uint40 oldExpiry = c.expiresAt;
        if (c.status != Status.Valid) revert NotValid();
        if (oldExpiry == 0) revert NoExpirySet();
        if (newExpiry <= oldExpiry) revert NotLater();
        c.expiresAt = newExpiry;
        emit CredentialExpiryExtended(credentialHash, newExpiry);
    }

    /// @notice The issuing issuer, or the admin (dispute / compromised issuer), can revoke.
    function revokeCredential(bytes32 credentialHash, bytes32 reasonHash) external {
        Credential storage c = credentials[credentialHash];
        address issuer = c.issuer;
        Status status = c.status;
        if (status == Status.None) revert CredentialNotFound();
        if (status != Status.Valid) revert AlreadyRevoked();
        bool byIssuer = issuer == msg.sender && hasRole(ISSUER_ROLE, msg.sender);
        if (!byIssuer && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAuthorised();

        c.status = Status.Revoked;
        unchecked {
            ++totalRevoked;
        }
        emit CredentialRevoked(credentialHash, msg.sender, reasonHash);
    }

    // --------------------------------------------------------------- public
    /// @notice Anyone can verify by hash. Valid only if: status Valid, not expired, issuer still authorised.
    function verifyCredential(bytes32 credentialHash)
        external
        view
        returns (bool valid, Status status, address issuer, uint40 expiresAt)
    {
        Credential memory c = credentials[credentialHash];
        bool expired = c.expiresAt != 0 && c.expiresAt <= block.timestamp;
        bool statusNotValid = c.status != Status.Valid;
        valid = !statusNotValid && !expired && hasRole(ISSUER_ROLE, c.issuer);
        return (valid, c.status, c.issuer, c.expiresAt);
    }
}
