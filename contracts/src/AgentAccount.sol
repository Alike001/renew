// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {Renew} from "./Renew.sol";

interface ITokenDomain {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
}

/// @title AgentAccount
/// @notice A tUSD8 account an AI agent can subscribe from, inside limits its human owner sets.
///
///         The account holds the money. The owner keeps full control. The agent holds a separate key
///         that can only sign three things, and only within the policy:
///           - a Renew `Subscribe` mandate: approved merchants only, price and period inside the caps,
///             no more than `maxSubscriptions`, before `expiresAt`;
///           - a tUSD8 permit for the Renew contract, up to `maxAllowance`;
///           - a Renew `Cancel` (cancelling is always allowed).
///         Anything else the agent signs is rejected by `isValidSignature` (ERC-1271), so a tricked or
///         stolen agent key can never do more than the policy allows. The agent never needs gas.
///
/// @dev ERC-1271 only receives a hash. The agent therefore sends the typed data with its signature:
///      `abi.encode(uint8 kind, bytes payload, bytes ecdsaSig)`. The account rebuilds the EIP-712 hash
///      from the payload, checks it equals the hash being verified, then checks the policy.
///      The owner signs plain 65-byte ECDSA signatures and is not limited by the policy.
///      Every owner action also works by signature (`executeBySig`), so the owner never needs gas either.
contract AgentAccount is IERC1271, EIP712 {
    struct Policy {
        address agent; // address(0) = no agent
        uint40 expiresAt;
        uint32 minPeriod; // stops a "max price every minute" drain
        uint32 maxPeriods;
        uint32 maxSubscriptions; // total subscriptions this account may hold
        uint128 maxPrice; // per period
        uint128 maxAllowance; // largest permit the agent may sign for Renew
    }

    uint8 public constant KIND_SUBSCRIBE = 1;
    uint8 public constant KIND_PERMIT = 2;
    uint8 public constant KIND_CANCEL = 3;

    bytes4 private constant MAGIC = 0x1626ba7e;
    bytes4 private constant INVALID = 0xffffffff;
    bytes32 public constant EXECUTE_TYPEHASH =
        keccak256("Execute(address target,uint256 value,bytes data,uint256 nonce,uint256 deadline)");
    bytes32 private constant PERMIT_TYPEHASH =
        keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");

    address public immutable owner;
    Renew public immutable renew;
    IERC20 public immutable token;

    Policy public policy;
    mapping(address merchant => bool) public merchantAllowed;
    uint256 public executeNonce;

    event PolicySet(Policy policy);
    event MerchantAllowed(address indexed merchant, bool allowed);
    event AgentRevoked(address indexed agent);
    event Executed(address indexed target, uint256 value, bytes data);

    error NotOwner();
    error ZeroAddress();
    error CallFailed(bytes reason);
    error SignatureExpired();
    error InvalidSignature();

    /// @dev The owner directly, or the account itself (an owner-signed `executeBySig` call).
    modifier onlyOwner() {
        if (msg.sender != owner && msg.sender != address(this)) revert NotOwner();
        _;
    }

    constructor(address owner_, Renew renew_, Policy memory policy_, address[] memory merchants_)
        EIP712("AgentAccount", "1")
    {
        if (owner_ == address(0) || address(renew_) == address(0)) revert ZeroAddress();
        owner = owner_;
        renew = renew_;
        token = renew_.token();
        policy = policy_;
        emit PolicySet(policy_);
        for (uint256 i; i < merchants_.length; ++i) {
            merchantAllowed[merchants_[i]] = true;
            emit MerchantAllowed(merchants_[i], true);
        }
    }

    // ------------------------------------------------------------------------------------------------
    // Owner controls
    // ------------------------------------------------------------------------------------------------

    function setPolicy(Policy calldata p) external onlyOwner {
        policy = p;
        emit PolicySet(p);
    }

    function setMerchant(address merchant, bool allowed) external onlyOwner {
        merchantAllowed[merchant] = allowed;
        emit MerchantAllowed(merchant, allowed);
    }

    /// @notice Instantly stop the agent key. Its future signatures are all invalid.
    function revokeAgent() external onlyOwner {
        emit AgentRevoked(policy.agent);
        policy.agent = address(0);
    }

    /// @notice Any call as the account: withdraw tUSD8, cancel a subscription, set an allowance to 0.
    function execute(address target, uint256 value, bytes calldata data)
        external
        onlyOwner
        returns (bytes memory result)
    {
        return _execute(target, value, data);
    }

    /// @notice Same as `execute`, authorised by the owner's signature, so a relayer can pay the gas.
    ///         Use it to revoke the agent, change limits, cancel or withdraw without holding tQDAY.
    function executeBySig(address target, uint256 value, bytes calldata data, uint256 deadline, bytes calldata sig)
        external
        returns (bytes memory)
    {
        if (block.timestamp > deadline) revert SignatureExpired();
        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(EXECUTE_TYPEHASH, target, value, keccak256(data), executeNonce++, deadline))
        );
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, sig);
        if (err != ECDSA.RecoverError.NoError || signer != owner) revert InvalidSignature();
        return _execute(target, value, data);
    }

    function _execute(address target, uint256 value, bytes calldata data) private returns (bytes memory result) {
        bool ok;
        (ok, result) = target.call{value: value}(data);
        if (!ok) revert CallFailed(result);
        emit Executed(target, value, data);
    }

    // solhint-disable-next-line func-name-mixedcase
    function DOMAIN_SEPARATOR() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ------------------------------------------------------------------------------------------------
    // ERC-1271
    // ------------------------------------------------------------------------------------------------

    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        if (signature.length == 65) {
            (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(hash, signature);
            return err == ECDSA.RecoverError.NoError && signer == owner ? MAGIC : INVALID;
        }
        return _agentAllows(hash, signature) ? MAGIC : INVALID;
    }

    /// @notice Explains why the agent's signature would be accepted or not (for the UI and the agent).
    function checkAgentSignature(bytes32 hash, bytes calldata signature)
        external
        view
        returns (bool ok, string memory reason)
    {
        return _check(hash, signature);
    }

    function _agentAllows(bytes32 hash, bytes calldata signature) private view returns (bool ok) {
        (ok,) = _check(hash, signature);
    }

    function _check(bytes32 hash, bytes calldata signature) private view returns (bool, string memory) {
        Policy memory p = policy;
        if (p.agent == address(0)) return (false, "no agent or agent revoked");

        (uint8 kind, bytes memory payload, bytes memory sig) = abi.decode(signature, (uint8, bytes, bytes));
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(hash, sig);
        if (err != ECDSA.RecoverError.NoError || signer != p.agent) return (false, "not signed by the agent");

        if (kind == KIND_CANCEL) {
            (uint256 subId, uint256 deadline) = abi.decode(payload, (uint256, uint256));
            bytes32 expected = _typed(
                renew.DOMAIN_SEPARATOR(), keccak256(abi.encode(renew.CANCEL_TYPEHASH(), subId, deadline))
            );
            if (expected != hash) return (false, "payload does not match hash");
            return (true, "");
        }

        if (block.timestamp > p.expiresAt) return (false, "agent permission expired");

        if (kind == KIND_PERMIT) {
            (address spender, uint256 value, uint256 nonce, uint256 deadline) =
                abi.decode(payload, (address, uint256, uint256, uint256));
            bytes32 expected = _typed(
                ITokenDomain(address(token)).DOMAIN_SEPARATOR(),
                keccak256(abi.encode(PERMIT_TYPEHASH, address(this), spender, value, nonce, deadline))
            );
            if (expected != hash) return (false, "payload does not match hash");
            if (spender != address(renew)) return (false, "permit only for Renew");
            if (value > p.maxAllowance) return (false, "allowance above limit");
            return (true, "");
        }

        if (kind == KIND_SUBSCRIBE) {
            Renew.Mandate memory m = abi.decode(payload, (Renew.Mandate));
            if (renew.hashMandate(m) != hash) return (false, "payload does not match hash");
            if (m.subscriber != address(this)) return (false, "mandate for another account");
            if (!merchantAllowed[renew.plan(m.planId).merchant]) return (false, "merchant not approved");
            if (m.price > p.maxPrice) return (false, "price above limit");
            if (m.period < p.minPeriod) return (false, "period shorter than allowed");
            if (m.maxPeriods > p.maxPeriods) return (false, "too many periods");
            if (renew.subscriptionsOf(address(this)) >= p.maxSubscriptions) return (false, "subscription limit reached");
            return (true, "");
        }

        return (false, "unknown kind");
    }

    function _typed(bytes32 domain, bytes32 structHash) private pure returns (bytes32 digest) {
        // keccak256("\x19\x01" ‖ domain ‖ structHash)
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            mstore(ptr, hex"1901")
            mstore(add(ptr, 0x02), domain)
            mstore(add(ptr, 0x22), structHash)
            digest := keccak256(ptr, 0x42)
        }
    }
}
