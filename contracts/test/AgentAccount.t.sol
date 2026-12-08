// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Renew} from "../src/Renew.sol";
import {AgentAccount} from "../src/AgentAccount.sol";
import {AgentAccountFactory} from "../src/AgentAccountFactory.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";
import {RenewBase} from "./utils/RenewBase.sol";
import {Sigs} from "./utils/Sigs.sol";

contract AgentAccountTest is RenewBase {
    AgentAccount internal account;
    AgentAccountFactory internal factory;
    address internal owner;
    uint256 internal ownerKey;
    address internal agent;
    uint256 internal agentKey;

    function _deployToken() internal override returns (IERC20) {
        return IERC20(address(new MockUSD8()));
    }

    function _fund(address to, uint256 amount) internal override {
        MockUSD8(address(token)).mint(to, amount);
    }

    function setUp() public override {
        super.setUp();
        (owner, ownerKey) = makeAddrAndKey("owner");
        (agent, agentKey) = makeAddrAndKey("agent");
        factory = new AgentAccountFactory(renew);
        vm.prank(relayer); // the owner pays nothing, not even to create the account
        account = factory.create(owner, _policy(), _merchants(), 0);
        _fund(address(account), 100e6);
    }

    function _policy() internal view returns (AgentAccount.Policy memory) {
        return AgentAccount.Policy({
            agent: agent,
            expiresAt: uint40(block.timestamp + 90 days),
            minPeriod: 7 days,
            maxPeriods: 12,
            maxSubscriptions: 2,
            maxPrice: 25e6,
            maxAllowance: 300e6
        });
    }

    function _merchants() internal view returns (address[] memory m) {
        m = new address[](1);
        m[0] = merchant;
    }

    // ------------------------------------------------------------------ agent signing helpers

    function _agentMandateSig(Renew.Mandate memory m, uint256 key) internal view returns (bytes memory) {
        return Sigs.agentSig(1, abi.encode(m), Sigs.sign(vm, key, renew.hashMandate(m)));
    }

    function _agentPermit(uint256 value, address spender) internal view returns (Renew.Permit memory p) {
        uint256 deadline = block.timestamp + 1 hours;
        uint256 nonce = MockUSD8(address(token)).nonces(address(account));
        bytes32 digest = Sigs.permitDigest(address(token), address(account), spender, value, deadline);
        p = Renew.Permit({
            value: value,
            deadline: deadline,
            signature: Sigs.agentSig(2, abi.encode(spender, value, nonce, deadline), Sigs.sign(vm, agentKey, digest))
        });
    }

    function _agentSubscribe(Renew.Mandate memory m) internal returns (uint256) {
        vm.prank(relayer);
        return renew.subscribe(m, _agentMandateSig(m, agentKey), _agentPermit(240e6, address(renew)));
    }

    // ------------------------------------------------------------------ allowed

    function test_agent_subscribesWithinPolicy_gasless() public {
        uint256 subId = _agentSubscribe(_mandate(address(account), 12, 1));
        assertEq(uint8(renew.status(subId)), uint8(Renew.Status.Active));
        assertEq(token.balanceOf(address(account)), 80e6);
        assertEq(token.allowance(address(account), address(renew)), 220e6);
        assertEq(agent.balance, 0, "agent never needs gas");
    }

    function test_agent_canAlwaysCancel_evenAfterExpiry() public {
        uint256 subId = _agentSubscribe(_mandate(address(account), 12, 1));
        vm.warp(block.timestamp + 200 days);
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 digest = Sigs.cancelDigest(renew, subId, deadline);
        bytes memory sig = Sigs.agentSig(3, abi.encode(subId, deadline), Sigs.sign(vm, agentKey, digest));
        renew.cancelBySig(subId, deadline, sig);
        assertEq(uint8(renew.status(subId)), uint8(Renew.Status.Cancelled));
    }

    function test_owner_signsAnything() public {
        Renew.Mandate memory m = _mandate(address(account), 12, 1);
        m.planId = _otherMerchantPlan(); // not on the agent's list; the owner may still subscribe
        m.price = 50e6;
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 permitDigest = Sigs.permitDigest(address(token), address(account), address(renew), 100e6, deadline);
        Renew.Permit memory p =
            Renew.Permit({value: 100e6, deadline: deadline, signature: Sigs.sign(vm, ownerKey, permitDigest)});
        renew.subscribe(m, Sigs.sign(vm, ownerKey, renew.hashMandate(m)), p);
        assertEq(token.balanceOf(address(account)), 50e6);
    }

    // ------------------------------------------------------------------ refused

    function test_agent_refused_unapprovedMerchant() public {
        vm.prank(makeAddr("otherMerchant"));
        uint256 other = renew.createPlan(payout, 10e6, PERIOD, GRACE, "Other, cheap");
        Renew.Mandate memory m = _mandate(address(account), 12, 1);
        (m.planId, m.price) = (other, 10e6); // within every limit except the merchant list
        _expectRefused(m, "merchant not approved");
    }

    function test_agent_refused_priceAboveLimit() public {
        vm.prank(merchant);
        uint256 pricey = renew.createPlan(payout, 30e6, PERIOD, GRACE, "Max");
        Renew.Mandate memory m = _mandate(address(account), 12, 1);
        (m.planId, m.price) = (pricey, 30e6);
        _expectRefused(m, "price above limit");
    }

    function test_agent_refused_periodTooShort() public {
        vm.prank(merchant);
        uint256 hourly = renew.createPlan(payout, 1e6, 1 hours, 10 minutes, "Hourly");
        Renew.Mandate memory m = _mandate(address(account), 12, 1);
        (m.planId, m.price, m.period, m.grace) = (hourly, 1e6, 1 hours, 10 minutes);
        _expectRefused(m, "period shorter than allowed");
    }

    function test_agent_refused_tooManyPeriods() public {
        _expectRefused(_mandate(address(account), 13, 1), "too many periods");
    }

    function test_agent_refused_subscriptionLimit() public {
        _agentSubscribe(_mandate(address(account), 1, 1));
        _agentSubscribe(_mandate(address(account), 1, 2));
        _expectRefused(_mandate(address(account), 1, 3), "subscription limit reached");
    }

    function test_agent_refused_afterExpiry() public {
        vm.warp(block.timestamp + 91 days);
        _expectRefused(_mandate(address(account), 12, 1), "agent permission expired");
    }

    function test_agent_refused_afterRevoke() public {
        vm.prank(owner);
        account.revokeAgent();
        _expectRefused(_mandate(address(account), 12, 1), "no agent or agent revoked");
    }

    function test_agent_refused_permitForOtherSpender() public {
        address thief = makeAddr("thief");
        Renew.Permit memory p = _agentPermit(10e6, thief);
        vm.expectRevert(MockUSD8.InvalidSignature.selector);
        MockUSD8(address(token)).permit(address(account), thief, 10e6, p.deadline, p.signature);
    }

    function test_agent_refused_permitAboveLimit() public {
        Renew.Permit memory p = _agentPermit(301e6, address(renew));
        vm.expectRevert(MockUSD8.InvalidSignature.selector);
        MockUSD8(address(token)).permit(address(account), address(renew), 301e6, p.deadline, p.signature);
    }

    function test_agent_refused_payloadSwap() public {
        // The agent signs a harmless mandate but attaches a different payload.
        Renew.Mandate memory signed = _mandate(address(account), 12, 1);
        Renew.Mandate memory shown = _mandate(address(account), 1, 1);
        bytes memory sig = Sigs.agentSig(1, abi.encode(shown), Sigs.sign(vm, agentKey, renew.hashMandate(signed)));
        (bool ok, string memory reason) = account.checkAgentSignature(renew.hashMandate(signed), sig);
        assertFalse(ok);
        assertEq(reason, "payload does not match hash");
    }

    function test_strangerKey_refused() public {
        (, uint256 strangerKey) = makeAddrAndKey("stranger");
        Renew.Mandate memory m = _mandate(address(account), 12, 1);
        bytes memory sig = _agentMandateSig(m, strangerKey);
        vm.expectRevert(Renew.InvalidSignature.selector);
        renew.subscribe(m, sig, _noPermit());
    }

    function test_onlyOwnerControls() public {
        vm.startPrank(agent);
        vm.expectRevert(AgentAccount.NotOwner.selector);
        account.revokeAgent();
        vm.expectRevert(AgentAccount.NotOwner.selector);
        account.setMerchant(agent, true);
        vm.expectRevert(AgentAccount.NotOwner.selector);
        account.execute(address(token), 0, abi.encodeCall(IERC20.transfer, (agent, 1)));
        vm.stopPrank();
    }

    function test_owner_withdraws() public {
        vm.prank(owner);
        account.execute(address(token), 0, abi.encodeCall(IERC20.transfer, (owner, 100e6)));
        assertEq(token.balanceOf(owner), 100e6);
    }

    // ------------------------------------------------------------------ factory and gasless owner

    function test_factory_addressCommitsToPolicy() public {
        assertEq(address(account), factory.accountAddress(owner, _policy(), _merchants(), 0));
        assertTrue(account.merchantAllowed(merchant));
        assertEq(account.owner(), owner);
        // Same owner, different (attacker-chosen) policy: a different address, never "yours".
        AgentAccount.Policy memory evil = _policy();
        evil.agent = makeAddr("attacker");
        assertTrue(factory.accountAddress(owner, evil, _merchants(), 0) != address(account));
        // Creating again returns the existing account instead of reverting.
        assertEq(address(factory.create(owner, _policy(), _merchants(), 0)), address(account));
    }

    function test_owner_revokesAgentBySig_gasless() public {
        bytes memory data = abi.encodeCall(AgentAccount.revokeAgent, ());
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory sig = _ownerExecSig(address(account), 0, data, deadline);
        vm.prank(relayer);
        account.executeBySig(address(account), 0, data, deadline, sig);
        (address a,,,,,,) = account.policy();
        assertEq(a, address(0));
        _expectRefused(_mandate(address(account), 12, 1), "no agent or agent revoked");
    }

    function test_owner_withdrawsBySig_andSigCannotBeReplayed() public {
        bytes memory data = abi.encodeCall(IERC20.transfer, (owner, 40e6));
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory sig = _ownerExecSig(address(token), 0, data, deadline);
        account.executeBySig(address(token), 0, data, deadline, sig);
        assertEq(token.balanceOf(owner), 40e6);
        vm.expectRevert(AgentAccount.InvalidSignature.selector);
        account.executeBySig(address(token), 0, data, deadline, sig);
    }

    function test_agent_cannotUseExecuteBySig() public {
        bytes memory data = abi.encodeCall(IERC20.transfer, (agent, 100e6));
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 digest = _execDigest(address(token), 0, data, deadline);
        bytes memory sig = Sigs.sign(vm, agentKey, digest);
        vm.expectRevert(AgentAccount.InvalidSignature.selector);
        account.executeBySig(address(token), 0, data, deadline, sig);
    }

    // ------------------------------------------------------------------ helpers

    function _execDigest(address target, uint256 value, bytes memory data, uint256 deadline)
        internal
        view
        returns (bytes32)
    {
        return Sigs.typed(
            account.DOMAIN_SEPARATOR(),
            keccak256(
                abi.encode(account.EXECUTE_TYPEHASH(), target, value, keccak256(data), account.executeNonce(), deadline)
            )
        );
    }

    function _ownerExecSig(address target, uint256 value, bytes memory data, uint256 deadline)
        internal
        view
        returns (bytes memory)
    {
        return Sigs.sign(vm, ownerKey, _execDigest(target, value, data, deadline));
    }

    function _otherMerchantPlan() internal returns (uint256 id) {
        vm.prank(makeAddr("otherMerchant"));
        id = renew.createPlan(payout, 50e6, PERIOD, GRACE, "Other");
    }

    function _expectRefused(Renew.Mandate memory m, string memory reason) internal {
        bytes memory sig = _agentMandateSig(m, agentKey);
        (bool ok, string memory why) = account.checkAgentSignature(renew.hashMandate(m), sig);
        assertFalse(ok, "policy should refuse");
        assertEq(why, reason);
        vm.expectRevert(Renew.InvalidSignature.selector);
        renew.subscribe(m, sig, _noPermit());
    }
}
