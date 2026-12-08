// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Renew} from "../../src/Renew.sol";
import {AgentAccount} from "../../src/AgentAccount.sol";
import {RenewBase} from "../utils/RenewBase.sol";
import {Sigs} from "../utils/Sigs.sol";

interface IFiatToken {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    function nonces(address) external view returns (uint256);
    function version() external view returns (string memory);
    function permit(address owner, address spender, uint256 value, uint256 deadline, bytes calldata signature)
        external;
}

/// @notice Runs Renew against the REAL tUSD8 (FiatToken v2.2) on a local fork of Aevum testnet.
///         Run with: make test-fork
contract RenewForkTest is RenewBase {
    address constant TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;

    function _deployToken() internal pure override returns (IERC20) {
        return IERC20(TUSD8);
    }

    function _fund(address to, uint256 amount) internal override {
        deal(TUSD8, to, token.balanceOf(to) + amount);
    }

    function setUp() public override {
        assertEq(block.chainid, 44005, "run with --fork-url aevum");
        super.setUp();
        _fund(alice, 100e6);
    }

    function test_fork_tokenIsFiatTokenV2_2() public view {
        assertEq(IFiatToken(TUSD8).version(), "2");
        assertEq(
            IFiatToken(TUSD8).DOMAIN_SEPARATOR(),
            keccak256(
                abi.encode(
                    keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                    keccak256("tUSD8"),
                    keccak256("2"),
                    uint256(44005),
                    TUSD8
                )
            )
        );
    }

    function test_fork_walletSubscribes_renews_cancels() public {
        uint256 subId = _subscribeAlice(12);
        assertEq(token.balanceOf(alice), 80e6);
        assertEq(token.balanceOf(payout), _net(PRICE));

        vm.warp(_periodStart(subId, 1));
        renew.charge(subId);
        assertEq(token.balanceOf(alice), 60e6);

        uint256 deadline = block.timestamp + 1 hours;
        renew.cancelBySig(subId, deadline, Sigs.sign(vm, aliceKey, Sigs.cancelDigest(renew, subId, deadline)));
        vm.warp(_periodStart(subId, 2));
        vm.expectRevert(abi.encodeWithSelector(Renew.ChargeNotPossible.selector, Renew.ChargeResult.NotDue));
        renew.charge(subId);
    }

    function test_fork_shortWallet_failsThenRecovers() public {
        uint256 subId = _subscribeAlice(12);
        vm.prank(alice);
        token.transfer(makeAddr("elsewhere"), 75e6); // alice spends her money; 5 left
        vm.warp(_periodStart(subId, 1));
        uint256[] memory ids = new uint256[](1);
        ids[0] = subId;
        Renew.ChargeResult[] memory r = renew.chargeMany(ids);
        assertEq(uint8(r[0]), uint8(Renew.ChargeResult.InsufficientBalance));

        _fund(alice, 20e6); // she tops up after the reminder
        vm.warp(block.timestamp + 1 days);
        renew.charge(subId);
        assertEq(uint8(renew.status(subId)), uint8(Renew.Status.Active));
    }

    /// @dev The key integration: real FiatToken v2.2 calls the AgentAccount's ERC-1271 check for the
    ///      permit, and Renew does the same for the mandate.
    function test_fork_agentAccount_subscribesViaErc1271() public {
        (address agent, uint256 agentKey) = makeAddrAndKey("agent");
        AgentAccount account = _newAgentAccount(agent);

        Renew.Mandate memory m = _mandate(address(account), 12, 1);
        bytes memory mandateSig = Sigs.agentSig(1, abi.encode(m), Sigs.sign(vm, agentKey, renew.hashMandate(m)));

        uint256 deadline = block.timestamp + 1 hours;
        uint256 nonce = IFiatToken(TUSD8).nonces(address(account));
        bytes32 digest = Sigs.permitDigest(TUSD8, address(account), address(renew), 240e6, deadline);
        bytes memory permitSig = Sigs.agentSig(
            2, abi.encode(address(renew), uint256(240e6), nonce, deadline), Sigs.sign(vm, agentKey, digest)
        );

        uint256 subId = renew.subscribe(m, mandateSig, Renew.Permit(240e6, deadline, permitSig));
        assertEq(uint8(renew.status(subId)), uint8(Renew.Status.Active));
        assertEq(token.balanceOf(address(account)), 30e6);
        assertEq(token.allowance(address(account), address(renew)), 220e6, "real tUSD8 accepted the ERC-1271 permit");

        // A permit for any other spender is refused by the real token.
        bytes32 badDigest = Sigs.permitDigest(TUSD8, address(account), agent, 10e6, deadline);
        bytes memory badSig = Sigs.agentSig(
            2,
            abi.encode(agent, uint256(10e6), IFiatToken(TUSD8).nonces(address(account)), deadline),
            Sigs.sign(vm, agentKey, badDigest)
        );
        vm.expectRevert();
        IFiatToken(TUSD8).permit(address(account), agent, 10e6, deadline, badSig);
    }

    function _newAgentAccount(address agent) internal returns (AgentAccount account) {
        address[] memory merchants = new address[](1);
        merchants[0] = merchant;
        account = new AgentAccount(
            makeAddr("owner"),
            renew,
            AgentAccount.Policy({
                agent: agent,
                expiresAt: uint40(block.timestamp + 30 days),
                minPeriod: 7 days,
                maxPeriods: 12,
                maxSubscriptions: 3,
                maxPrice: 25e6,
                maxAllowance: 300e6
            }),
            merchants
        );
        _fund(address(account), 50e6);
    }
}
