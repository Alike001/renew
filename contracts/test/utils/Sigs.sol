// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {Renew} from "../../src/Renew.sol";

interface IDomain {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    function nonces(address) external view returns (uint256);
}

/// @dev Builds the signatures a wallet (or the agent) would produce.
library Sigs {
    bytes32 internal constant PERMIT_TYPEHASH =
        keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");

    function typed(bytes32 domain, bytes32 structHash) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", domain, structHash));
    }

    function sign(Vm vm, uint256 pk, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function permitDigest(address token, address owner, address spender, uint256 value, uint256 deadline)
        internal
        view
        returns (bytes32)
    {
        uint256 nonce = IDomain(token).nonces(owner);
        return typed(
            IDomain(token).DOMAIN_SEPARATOR(),
            keccak256(abi.encode(PERMIT_TYPEHASH, owner, spender, value, nonce, deadline))
        );
    }

    function cancelDigest(Renew renew, uint256 subId, uint256 deadline) internal view returns (bytes32) {
        return typed(renew.DOMAIN_SEPARATOR(), keccak256(abi.encode(renew.CANCEL_TYPEHASH(), subId, deadline)));
    }

    /// @dev The structured signature the AgentAccount expects from its agent key.
    function agentSig(uint8 kind, bytes memory payload, bytes memory ecdsaSig) internal pure returns (bytes memory) {
        return abi.encode(kind, payload, ecdsaSig);
    }
}
