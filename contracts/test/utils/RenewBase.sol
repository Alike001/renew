// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Renew} from "../../src/Renew.sol";
import {Sigs} from "./Sigs.sol";

/// @dev Shared setup for unit tests (MockUSD8) and fork tests (real tUSD8).
abstract contract RenewBase is Test {
    IERC20 internal token;
    Renew internal renew;

    address internal feeRecipient = makeAddr("feeRecipient");
    address internal merchant = makeAddr("merchant");
    address internal payout = makeAddr("payout");
    address internal relayer = makeAddr("relayer");
    address internal alice;
    uint256 internal aliceKey;

    uint128 internal constant PRICE = 20e6; // 20 tUSD8
    uint32 internal constant PERIOD = 30 days;
    uint32 internal constant GRACE = 3 days;
    uint16 internal constant FEE_BPS = 50; // 0.5%

    uint256 internal planId;

    function _deployToken() internal virtual returns (IERC20);
    function _fund(address to, uint256 amount) internal virtual;

    function setUp() public virtual {
        (alice, aliceKey) = makeAddrAndKey("alice");
        token = _deployToken();
        renew = new Renew(token, FEE_BPS, feeRecipient);
        vm.prank(merchant);
        planId = renew.createPlan(payout, PRICE, PERIOD, GRACE, "Pro plan");
    }

    // ------------------------------------------------------------------ helpers

    function _mandate(address subscriber, uint256 maxPeriods, uint256 nonce)
        internal
        view
        returns (Renew.Mandate memory)
    {
        return Renew.Mandate({
            subscriber: subscriber,
            planId: planId,
            price: PRICE,
            period: PERIOD,
            grace: GRACE,
            maxPeriods: maxPeriods,
            nonce: nonce,
            deadline: block.timestamp + 1 hours
        });
    }

    function _signMandate(uint256 pk, Renew.Mandate memory m) internal view returns (bytes memory) {
        return Sigs.sign(vm, pk, renew.hashMandate(m));
    }

    function _signPermit(uint256 pk, address owner, uint256 value) internal view returns (Renew.Permit memory) {
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 digest = Sigs.permitDigest(address(token), owner, address(renew), value, deadline);
        return Renew.Permit({value: value, deadline: deadline, signature: Sigs.sign(vm, pk, digest)});
    }

    function _noPermit() internal pure returns (Renew.Permit memory p) {}

    /// @dev Alice subscribes for `maxPeriods`, gaslessly: she signs, the relayer submits.
    function _subscribeAlice(uint256 maxPeriods) internal returns (uint256 subId) {
        Renew.Mandate memory m = _mandate(alice, maxPeriods, 1);
        bytes memory sig = _signMandate(aliceKey, m);
        Renew.Permit memory p = _signPermit(aliceKey, alice, uint256(PRICE) * maxPeriods);
        vm.prank(relayer);
        subId = renew.subscribe(m, sig, p);
    }

    function _periodStart(uint256 subId, uint256 k) internal view returns (uint256) {
        Renew.Subscription memory s = renew.subscription(subId);
        return uint256(s.startAt) + k * s.period;
    }

    function _net(uint256 amount) internal pure returns (uint256) {
        return amount - amount * FEE_BPS / 10_000;
    }
}
