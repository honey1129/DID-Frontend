// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title DIDRegistry (DID -> Document URI / Controller)
/// @notice Minimal DID Registry with:
///         - controller-per-DID authorization
///         - EIP-712 typed data signatures (meta-tx / relayer-friendly)
///         - events, nonce/version anti-replay
///         - deactivate support
///
/// Design notes:
/// - DID Document is stored off-chain (URI). On-chain stores docURI + docHash (optional but recommended).
/// - Updates are authorized by the current controller, either:
///   (a) direct tx from controller (msg.sender == controller), OR
///   (b) EIP-712 signature by controller submitted by any relayer.
/// - Nonce starts at 1 on register and increments by 1 on each state change.
/// - "version" is represented by `nonce` (same meaning: monotonically increasing revision).
contract DIDRegistry {
  // ============
  // Errors
  // ============
  error AlreadyRegistered(bytes32 didKey);
  error NotRegistered(bytes32 didKey);
  error InactiveDID(bytes32 didKey);
  error InvalidController(address controller);
  error Unauthorized(address caller);
  error BadNonce(uint64 expected, uint64 provided);
  error SignatureExpired(uint64 deadline);
  error BadSignature();
  error InvalidSignatureLength(uint256 len);

  // ============
  // Events
  // ============
  event DIDRegistered(
    bytes32 indexed didKey,
    string did,
    address indexed controller,
    string docURI,
    bytes32 docHash,
    uint64 version
  );

  event DIDUpdated(
    bytes32 indexed didKey,
    string did,
    address indexed controller,
    string docURI,
    bytes32 docHash,
    uint64 version
  );

  event ControllerRotated(
    bytes32 indexed didKey,
    string did,
    address indexed oldController,
    address indexed newController,
    uint64 version
  );

  event DIDDeactivated(bytes32 indexed didKey, string did, address indexed controller, uint64 version);

  // ============
  // Storage
  // ============
  struct Record {
    address controller; // Who can update this DID
    string docURI;      // Off-chain DID Document location (ipfs://... or https://...)
    bytes32 docHash;    // Hash commitment to DID Document content (recommended)
    uint64 nonce;       // Anti-replay and versioning (starts at 1 after registration)
    bool active;        // Deactivation flag
  }

  mapping(bytes32 => Record) private _records;

  // ============
  // EIP-712
  // ============
  bytes32 private constant _EIP712_DOMAIN_TYPEHASH =
  keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

  bytes32 private constant _NAME_HASH = keccak256(bytes("DIDRegistry"));
  bytes32 private constant _VERSION_HASH = keccak256(bytes("1"));

  // Typed data for each action. We sign uriHash instead of raw string to keep typed data fixed-size.
  bytes32 public constant REGISTER_TYPEHASH =
        keccak256("Register(bytes32 didKey,address controller,bytes32 uriHash,bytes32 docHash,uint64 nonce,uint64 deadline)");

    bytes32 public constant UPDATE_TYPEHASH =
        keccak256("UpdateDoc(bytes32 didKey,bytes32 uriHash,bytes32 docHash,uint64 nonce,uint64 deadline)");

    bytes32 public constant ROTATE_TYPEHASH =
        keccak256("RotateController(bytes32 didKey,address newController,uint64 nonce,uint64 deadline)");

    bytes32 public constant DEACTIVATE_TYPEHASH =
        keccak256("Deactivate(bytes32 didKey,uint64 nonce,uint64 deadline)");

    // secp256k1n/2 to prevent signature malleability (EIP-2).
    // See: https://eips.ethereum.org/EIPS/eip-2
    uint256 private constant _SECP256K1N_HALF =
        0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;

    // ============
    // Public helpers
    // ============
    /// @notice Compute DID key (caller should normalize DID off-chain if needed).
    function didKeyOf(string calldata did) public pure returns (bytes32) {
        return keccak256(bytes(did));
    }

    /// @notice Resolve DID data.
    function resolve(string calldata did)
        external
        view
        returns (bytes32 didKey, address controller, string memory docURI, bytes32 docHash, uint64 version, bool active)
    {
        didKey = didKeyOf(did);
        Record storage r = _records[didKey];
        if (r.nonce == 0) revert NotRegistered(didKey);
        return (didKey, r.controller, r.docURI, r.docHash, r.nonce, r.active);
    }

    /// @notice Resolve by didKey (cheaper if you already computed it off-chain).
    function resolveByKey(bytes32 didKey)
        external
        view
        returns (address controller, string memory docURI, bytes32 docHash, uint64 version, bool active)
    {
        Record storage r = _records[didKey];
        if (r.nonce == 0) revert NotRegistered(didKey);
        return (r.controller, r.docURI, r.docHash, r.nonce, r.active);
    }

    // ============
    // Write functions
    // ============
    /// @notice Register a new DID (nonce must be 1).
    /// @dev Authorized by `controller`. If caller is controller, signature can be empty.
    function register(
        string calldata did,
        address controller,
        string calldata docURI,
        bytes32 docHash,
        uint64 nonce,
        uint64 deadline,
        bytes calldata signature
    ) external {
        if (controller == address(0)) revert InvalidController(controller);

        bytes32 didKey = didKeyOf(did);
        Record storage r = _records[didKey];
        if (r.nonce != 0) revert AlreadyRegistered(didKey);

        if (nonce != 1) revert BadNonce(1, nonce);

        _requireAuthRegister(
            didKey,
            controller,
            _hashURI(docURI),
            docHash,
            nonce,
            deadline,
            signature
        );

        // State
        r.controller = controller;
        r.docURI = docURI;
        r.docHash = docHash;
        r.nonce = nonce;
        r.active = true;

        emit DIDRegistered(didKey, did, controller, docURI, docHash, r.nonce);
    }

    /// @notice Update the DID Document pointer/hash.
    /// @dev Authorized by current controller. Nonce must equal currentNonce + 1.
    function updateDoc(
        string calldata did,
        string calldata newDocURI,
        bytes32 newDocHash,
        uint64 nonce,
        uint64 deadline,
        bytes calldata signature
    ) external {
        bytes32 didKey = didKeyOf(did);
        Record storage r = _records[didKey];
        if (r.nonce == 0) revert NotRegistered(didKey);
        if (!r.active) revert InactiveDID(didKey);

        uint64 expected = r.nonce + 1;
        if (nonce != expected) revert BadNonce(expected, nonce);

        _requireAuthUpdate(
            didKey,
            r.controller,
            _hashURI(newDocURI),
            newDocHash,
            nonce,
            deadline,
            signature
        );

        r.docURI = newDocURI;
        r.docHash = newDocHash;
        r.nonce = nonce;

        emit DIDUpdated(didKey, did, r.controller, newDocURI, newDocHash, r.nonce);
    }

    /// @notice Rotate controller (key rotation / wallet migration).
    /// @dev Authorized by current controller. Nonce must equal currentNonce + 1.
    function rotateController(
        string calldata did,
        address newController,
        uint64 nonce,
        uint64 deadline,
        bytes calldata signature
    ) external {
        if (newController == address(0)) revert InvalidController(newController);

        bytes32 didKey = didKeyOf(did);
        Record storage r = _records[didKey];
        if (r.nonce == 0) revert NotRegistered(didKey);
        if (!r.active) revert InactiveDID(didKey);

        uint64 expected = r.nonce + 1;
        if (nonce != expected) revert BadNonce(expected, nonce);
        address oldController = r.controller;

        _requireAuthRotate(
            didKey,
            oldController,
            newController,
            nonce,
            deadline,
            signature
        );

        r.controller = newController;
        r.nonce = nonce;

        emit ControllerRotated(didKey, did, oldController, newController, r.nonce);
    }

    /// @notice Deactivate a DID (irreversible in this minimal contract).
    /// @dev Authorized by current controller. Nonce must equal currentNonce + 1.
    function deactivate(
        string calldata did,
        uint64 nonce,
        uint64 deadline,
        bytes calldata signature
    ) external {
        bytes32 didKey = didKeyOf(did);
        Record storage r = _records[didKey];
        if (r.nonce == 0) revert NotRegistered(didKey);
        if (!r.active) revert InactiveDID(didKey);

        uint64 expected = r.nonce + 1;
        if (nonce != expected) revert BadNonce(expected, nonce);

        _requireAuthDeactivate(
            didKey,
            r.controller,
            nonce,
            deadline,
            signature
        );

        r.active = false;
        r.nonce = nonce;

        emit DIDDeactivated(didKey, did, r.controller, r.nonce);
    }

    // ============
    // Internal: Auth / EIP-712 verification
    // ============
    function _requireAuthRegister(
        bytes32 didKey,
        address controller,
        bytes32 uriHash,
        bytes32 docHash,
        uint64 nonce,
        uint64 deadline,
        bytes calldata signature
    ) internal view {
        if (deadline != 0 && uint64(block.timestamp) > deadline) revert SignatureExpired(deadline);

        // Direct tx by controller is allowed without signature.
        if (msg.sender == controller) return;

        // Otherwise require valid signature from controller.
        bytes32 structHash = keccak256(abi.encode(
            REGISTER_TYPEHASH,
            didKey,
            controller,
            uriHash,
            docHash,
            nonce,
            deadline
        ));

        bytes32 digest = _hashTypedDataV4(structHash);
        _checkSig(controller, digest, signature);
    }

    function _requireAuthUpdate(
        bytes32 didKey,
        address controller,
        bytes32 uriHash,
        bytes32 docHash,
        uint64 expectedNonce,
        uint64 deadline,
        bytes calldata signature
    ) internal view {
        if (expectedNonce == 0) revert BadNonce(1, expectedNonce); // defensive
        if (deadline != 0 && uint64(block.timestamp) > deadline) revert SignatureExpired(deadline);

        // Direct tx
        if (msg.sender == controller) return;

        bytes32 structHash = keccak256(abi.encode(
            UPDATE_TYPEHASH,
            didKey,
            uriHash,
            docHash,
            expectedNonce,
            deadline
        ));

        bytes32 digest = _hashTypedDataV4(structHash);
        _checkSig(controller, digest, signature);
    }

    function _requireAuthRotate(
        bytes32 didKey,
        address oldController,
        address newController,
        uint64 expectedNonce,
        uint64 deadline,
        bytes calldata signature
    ) internal view {
        if (deadline != 0 && uint64(block.timestamp) > deadline) revert SignatureExpired(deadline);

        // Direct tx
        if (msg.sender == oldController) return;

        bytes32 structHash = keccak256(abi.encode(
            ROTATE_TYPEHASH,
            didKey,
            newController,
            expectedNonce,
            deadline
        ));

        bytes32 digest = _hashTypedDataV4(structHash);
        _checkSig(oldController, digest, signature);
    }

    function _requireAuthDeactivate(
        bytes32 didKey,
        address controller,
        uint64 expectedNonce,
        uint64 deadline,
        bytes calldata signature
    ) internal view {
        if (deadline != 0 && uint64(block.timestamp) > deadline) revert SignatureExpired(deadline);

        // Direct tx
        if (msg.sender == controller) return;

        bytes32 structHash = keccak256(abi.encode(
            DEACTIVATE_TYPEHASH,
            didKey,
            expectedNonce,
            deadline
        ));

        bytes32 digest = _hashTypedDataV4(structHash);
        _checkSig(controller, digest, signature);
    }

    // ============
    // Internal: Nonce checks (optional extension)
    // ============
    // This contract enforces nonces by construction:
    // - register always sets nonce to 1
    // - update/rotate/deactivate sets nonce to current+1
    // In case you want stronger explicit checks (e.g. passing nonce in calldata),
    // you can add parameters and compare to `expectedNonce` with:
    // if (provided != expected) revert BadNonce(expected, provided);

    // ============
    // EIP-712 helpers
    // ============
    function domainSeparatorV4() public view returns (bytes32) {
        return keccak256(abi.encode(
            _EIP712_DOMAIN_TYPEHASH,
            _NAME_HASH,
            _VERSION_HASH,
            block.chainid,
            address(this)
        ));
    }

    function _hashTypedDataV4(bytes32 structHash) internal view returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", domainSeparatorV4(), structHash));
    }

    function _hashURI(string calldata uri) internal pure returns (bytes32) {
        return keccak256(bytes(uri));
    }

    function _checkSig(address signer, bytes32 digest, bytes calldata signature) internal pure {
        if (signature.length != 65) revert InvalidSignatureLength(signature.length);

        bytes32 r;
        bytes32 s;
        uint8 v;

        // solhint-disable-next-line no-inline-assembly
        assembly {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 32))
            v := byte(0, calldataload(add(signature.offset, 64)))
        }

        if (uint256(s) > _SECP256K1N_HALF) revert BadSignature();
        if (v != 27 && v != 28) revert BadSignature();

        address recovered = ecrecover(digest, v, r, s);
        if (recovered == address(0) || recovered != signer) revert BadSignature();
    }
}
