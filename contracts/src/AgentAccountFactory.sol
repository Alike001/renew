// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Create2} from "@openzeppelin/contracts/utils/Create2.sol";
import {AgentAccount} from "./AgentAccount.sol";
import {Renew} from "./Renew.sol";

/// @title AgentAccountFactory
/// @notice Deploys AgentAccounts, so an owner never needs gas: anyone (the relayer) can deploy.
/// @dev The address commits to the owner AND the starting policy and merchant list. Nobody can
///      deploy an account at "your" address with a different policy than the one you chose.
contract AgentAccountFactory {
    Renew public immutable renew;

    event AccountCreated(address indexed account, address indexed owner, address indexed agent);

    constructor(Renew renew_) {
        renew = renew_;
    }

    function create(address owner, AgentAccount.Policy calldata policy, address[] calldata merchants, uint256 salt)
        external
        returns (AgentAccount account)
    {
        address predicted = accountAddress(owner, policy, merchants, salt);
        if (predicted.code.length != 0) return AgentAccount(predicted);
        account = new AgentAccount{salt: _salt(owner, policy, merchants, salt)}(owner, renew, policy, merchants);
        emit AccountCreated(address(account), owner, policy.agent);
    }

    function accountAddress(
        address owner,
        AgentAccount.Policy calldata policy,
        address[] calldata merchants,
        uint256 salt
    ) public view returns (address) {
        bytes32 initHash = keccak256(
            abi.encodePacked(type(AgentAccount).creationCode, abi.encode(owner, renew, policy, merchants))
        );
        return Create2.computeAddress(_salt(owner, policy, merchants, salt), initHash);
    }

    function _salt(address owner, AgentAccount.Policy calldata policy, address[] calldata merchants, uint256 salt)
        private
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(owner, policy, merchants, salt));
    }
}
