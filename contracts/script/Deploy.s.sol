// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Renew} from "../src/Renew.sol";
import {AgentAccountFactory} from "../src/AgentAccountFactory.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";

/// @notice Deploys Renew + AgentAccountFactory and the demo merchant's plans.
///         Aevum (44005) and `make fork` (440050) use the real tUSD8; plain anvil gets a MockUSD8.
///
///         Env (all optional):
///           FEE_BPS        protocol fee in basis points (default 50 = 0.5%)
///           FEE_RECIPIENT  where fees go (default: the deployer)
///           PAYOUT         where the demo plans pay out (default: the deployer)
///
///         Writes the addresses to deployments/<chainId>.json for the services and the web app.
contract Deploy is Script {
    address constant TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;

    function run() external {
        address deployer = msg.sender;
        uint16 feeBps = uint16(vm.envOr("FEE_BPS", uint256(50)));
        address feeRecipient = vm.envOr("FEE_RECIPIENT", deployer);
        address payout = vm.envOr("PAYOUT", deployer);

        vm.startBroadcast();

        IERC20 token = (block.chainid == 44005 || block.chainid == 440050)
            ? IERC20(TUSD8)
            : IERC20(address(new MockUSD8()));
        uint256 startBlock = block.number;
        Renew renew = new Renew(token, feeBps, feeRecipient);
        AgentAccountFactory factory = new AgentAccountFactory(renew);

        // Demo merchant plans. Short periods let a 3-minute video show real renewals on chain.
        uint256 livePlan = renew.createPlan(
            payout,
            1e5, // 0.10 tUSD8: the faucet gives 5 tUSD8, enough for ~50 live renewals
            3 minutes,
            2 minutes,
            '{"name":"Writer Pro (live demo)","business":"Demo AI writing tool","every":"3 minutes"}'
        );
        uint256 monthlyPlan = renew.createPlan(
            payout,
            20e6,
            30 days,
            3 days,
            '{"name":"Writer Pro","business":"Demo AI writing tool","every":"month"}'
        );
        uint256 agentPlan = renew.createPlan(
            payout,
            5e4, // 0.05 tUSD8
            5 minutes,
            3 minutes,
            '{"name":"Market data feed (for agents)","business":"Demo data API","every":"5 minutes"}'
        );

        vm.stopBroadcast();

        console.log("Token              ", address(token));
        console.log("Renew              ", address(renew));
        console.log("AgentAccountFactory", address(factory));
        console.log("Plans live/monthly/agent", livePlan, monthlyPlan, agentPlan);

        string memory o = "deployment";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeUint(o, "startBlock", startBlock);
        vm.serializeAddress(o, "token", address(token));
        vm.serializeAddress(o, "renew", address(renew));
        vm.serializeAddress(o, "agentAccountFactory", address(factory));
        vm.serializeAddress(o, "merchant", deployer);
        vm.serializeUint(o, "livePlan", livePlan);
        vm.serializeUint(o, "monthlyPlan", monthlyPlan);
        string memory json = vm.serializeUint(o, "agentPlan", agentPlan);
        vm.writeJson(json, string.concat("deployments/", vm.toString(block.chainid), ".json"));
    }
}
