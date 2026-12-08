// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Renew} from "../src/Renew.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";
import {RenewBase} from "./utils/RenewBase.sol";
import {Sigs} from "./utils/Sigs.sol";

contract RenewTest is RenewBase {
    function _deployToken() internal override returns (IERC20) {
        return IERC20(address(new MockUSD8()));
    }

    function _fund(address to, uint256 amount) internal override {
        MockUSD8(address(token)).mint(to, amount);
    }

    function setUp() public override {
        super.setUp();
        _fund(alice, 100e6);
    }

    // ================================================================ plans

    function test_createPlan_storesTerms() public view {
        Renew.Plan memory p = renew.plan(planId);
        assertEq(p.merchant, merchant);
        assertEq(p.payout, payout);
        assertEq(p.price, PRICE);
        assertEq(p.period, PERIOD);
        assertEq(p.grace, GRACE);
        assertTrue(p.active);
    }

    function test_createPlan_rejectsBadTerms() public {
        vm.expectRevert(Renew.BadPlan.selector);
        renew.createPlan(payout, 0, PERIOD, GRACE, "");
        vm.expectRevert(Renew.BadPlan.selector);
        renew.createPlan(payout, PRICE, 59, 0, ""); // shorter than a minute
        vm.expectRevert(Renew.BadPlan.selector);
        renew.createPlan(payout, PRICE, PERIOD, PERIOD, ""); // grace must be shorter than the period
        vm.expectRevert(Renew.ZeroAddress.selector);
        renew.createPlan(address(0), PRICE, PERIOD, GRACE, "");
    }

    function test_constructor_rejectsHighFee() public {
        vm.expectRevert(Renew.FeeTooHigh.selector);
        new Renew(token, 501, feeRecipient);
    }

    function test_setPlanActive_onlyMerchant_andBlocksNewSubscribers() public {
        vm.expectRevert(Renew.NotMerchant.selector);
        renew.setPlanActive(planId, false);

        vm.prank(merchant);
        renew.setPlanActive(planId, false);

        Renew.Mandate memory m = _mandate(alice, 12, 1);
        bytes memory sig = _signMandate(aliceKey, m);
        Renew.Permit memory p = _signPermit(aliceKey, alice, 240e6);
        vm.expectRevert(Renew.PlanInactive.selector);
        renew.subscribe(m, sig, p);
    }

    // ================================================================ subscribe

    function test_subscribe_gasless_chargesFirstPeriod() public {
        uint256 subId = _subscribeAlice(12);

        assertEq(subId, 1);
        assertEq(token.balanceOf(alice), 80e6, "alice paid 20");
        assertEq(token.balanceOf(payout), _net(PRICE), "merchant got 20 minus fee");
        assertEq(token.balanceOf(feeRecipient), PRICE - _net(PRICE), "fee 0.5%");
        assertEq(token.balanceOf(address(renew)), 0, "contract never keeps funds");
        assertEq(uint8(renew.status(subId)), uint8(Renew.Status.Active));
        assertEq(renew.subscriptionsOf(alice), 1);
        assertEq(renew.nextChargeAt(subId), block.timestamp + PERIOD);
        assertEq(renew.remainingCommitment(subId), 11 * uint256(PRICE));
    }

    function test_subscribe_withExistingAllowance_noPermit() public {
        vm.prank(alice);
        token.approve(address(renew), 40e6);
        Renew.Mandate memory m = _mandate(alice, 2, 1);
        uint256 subId = renew.subscribe(m, _signMandate(aliceKey, m), _noPermit());
        assertEq(uint8(renew.status(subId)), uint8(Renew.Status.Active));
    }

    function test_subscribe_permitFrontRun_stillWorks() public {
        Renew.Mandate memory m = _mandate(alice, 12, 1);
        bytes memory sig = _signMandate(aliceKey, m);
        Renew.Permit memory p = _signPermit(aliceKey, alice, 240e6);
        // An attacker submits the permit first. The subscription must still go through.
        MockUSD8(address(token)).permit(alice, address(renew), p.value, p.deadline, p.signature);
        renew.subscribe(m, sig, p);
        assertEq(token.balanceOf(alice), 80e6);
    }

    function test_subscribe_rejectsTermsDifferentFromPlan() public {
        Renew.Mandate memory m = _mandate(alice, 12, 1);
        m.price = PRICE - 1; // the UI showed a different price than the plan
        bytes memory sig = _signMandate(aliceKey, m);
        vm.expectRevert(Renew.TermsMismatch.selector);
        renew.subscribe(m, sig, _noPermit());
    }

    function test_subscribe_rejectsWrongSigner() public {
        (, uint256 malloryKey) = makeAddrAndKey("mallory");
        Renew.Mandate memory m = _mandate(alice, 12, 1);
        bytes memory sig = _signMandate(malloryKey, m);
        vm.expectRevert(Renew.InvalidSignature.selector);
        renew.subscribe(m, sig, _noPermit());
    }

    function test_subscribe_rejectsReplay() public {
        Renew.Mandate memory m = _mandate(alice, 12, 1);
        bytes memory sig = _signMandate(aliceKey, m);
        Renew.Permit memory p = _signPermit(aliceKey, alice, 480e6);
        renew.subscribe(m, sig, p);
        vm.expectRevert(Renew.NonceUsed.selector);
        renew.subscribe(m, sig, _noPermit());
    }

    function test_subscribe_rejectsExpiredSignature() public {
        Renew.Mandate memory m = _mandate(alice, 12, 1);
        bytes memory sig = _signMandate(aliceKey, m);
        vm.warp(m.deadline + 1);
        vm.expectRevert(Renew.SignatureExpired.selector);
        renew.subscribe(m, sig, _noPermit());
    }

    function test_subscribe_rejectsBadMaxPeriods() public {
        Renew.Mandate memory m = _mandate(alice, 0, 1);
        bytes memory sig = _signMandate(aliceKey, m);
        vm.expectRevert(Renew.BadMaxPeriods.selector);
        renew.subscribe(m, sig, _noPermit());
    }

    function test_subscribe_revertsIfFirstPeriodCantBePaid() public {
        (address bob, uint256 bobKey) = makeAddrAndKey("bob"); // no tUSD8
        Renew.Mandate memory m = _mandate(bob, 12, 1);
        bytes memory sig = _signMandate(bobKey, m);
        Renew.Permit memory p = _signPermit(bobKey, bob, 240e6);
        vm.expectRevert(abi.encodeWithSelector(Renew.ChargeNotPossible.selector, Renew.ChargeResult.InsufficientBalance));
        renew.subscribe(m, sig, p);
        assertEq(renew.subscriptionCount(), 0);
    }

    // ================================================================ renewals

    function test_charge_notBeforeNextPeriod() public {
        uint256 subId = _subscribeAlice(12);
        vm.warp(_periodStart(subId, 1) - 1);
        vm.expectRevert(abi.encodeWithSelector(Renew.ChargeNotPossible.selector, Renew.ChargeResult.NotDue));
        renew.charge(subId);
    }

    function test_charge_renewsEachPeriodOnce() public {
        uint256 subId = _subscribeAlice(12);
        vm.warp(_periodStart(subId, 1));
        assertEq(uint8(renew.status(subId)), uint8(Renew.Status.PastDue));
        renew.charge(subId); // anyone can trigger it
        assertEq(token.balanceOf(alice), 60e6);
        assertEq(uint8(renew.status(subId)), uint8(Renew.Status.Active));

        vm.expectRevert(abi.encodeWithSelector(Renew.ChargeNotPossible.selector, Renew.ChargeResult.NotDue));
        renew.charge(subId); // never twice in one period
    }

    function test_charge_lapsedPeriodIsNeverBackCharged() public {
        uint256 subId = _subscribeAlice(12);
        // Period 1 passes, grace passes, nobody charged.
        vm.warp(_periodStart(subId, 1) + GRACE + 1);
        assertEq(uint8(renew.status(subId)), uint8(Renew.Status.Lapsed));
        vm.expectRevert(abi.encodeWithSelector(Renew.ChargeNotPossible.selector, Renew.ChargeResult.NotDue));
        renew.charge(subId);
        assertEq(renew.remainingCommitment(subId), 10 * uint256(PRICE), "period 1 is gone for good");

        // Period 2 can be charged normally, for one price only.
        vm.warp(_periodStart(subId, 2));
        renew.charge(subId);
        assertEq(token.balanceOf(alice), 60e6, "only periods 0 and 2 were paid");
    }

    function test_charge_stopsAfterMaxPeriods() public {
        _fund(alice, 1000e6);
        uint256 subId = _subscribeAlice(3);
        for (uint256 k = 1; k < 3; ++k) {
            vm.warp(_periodStart(subId, k));
            renew.charge(subId);
        }
        vm.warp(_periodStart(subId, 3));
        assertEq(uint8(renew.status(subId)), uint8(Renew.Status.Ended));
        assertEq(renew.nextChargeAt(subId), 0);
        vm.expectRevert(abi.encodeWithSelector(Renew.ChargeNotPossible.selector, Renew.ChargeResult.NotDue));
        renew.charge(subId);
    }

    function test_chargeMany_recordsFailureAndContinues() public {
        uint256 subA = _subscribeAlice(12);
        (address bob, uint256 bobKey) = makeAddrAndKey("bob");
        _fund(bob, 20e6); // enough for the first period only
        Renew.Mandate memory m = _mandate(bob, 12, 1);
        renew.subscribe(m, _signMandate(bobKey, m), _signPermit(bobKey, bob, 240e6));
        uint256 subB = 2;

        vm.warp(_periodStart(subA, 1));
        uint256[] memory ids = new uint256[](3);
        (ids[0], ids[1], ids[2]) = (subA, subB, 999);

        vm.expectEmit(true, true, true, true, address(renew));
        emit Renew.ChargeFailed(subB, 1, bob, Renew.ChargeResult.InsufficientBalance);
        Renew.ChargeResult[] memory r = renew.chargeMany(ids);

        assertEq(uint8(r[0]), uint8(Renew.ChargeResult.Charged));
        assertEq(uint8(r[1]), uint8(Renew.ChargeResult.InsufficientBalance));
        assertEq(uint8(r[2]), uint8(Renew.ChargeResult.NotDue));
        assertEq(uint8(renew.status(subB)), uint8(Renew.Status.PastDue));

        // Bob tops up during the grace window; the retry recovers the payment.
        _fund(bob, 20e6);
        vm.warp(_periodStart(subB, 1) + 1 days);
        renew.charge(subB);
        assertEq(uint8(renew.status(subB)), uint8(Renew.Status.Active));
    }

    function test_chargeMany_reportsMissingAllowance() public {
        uint256 subId = _subscribeAlice(12);
        vm.prank(alice);
        token.approve(address(renew), 0); // alice revokes the allowance
        vm.warp(_periodStart(subId, 1));
        uint256[] memory ids = new uint256[](1);
        ids[0] = subId;
        Renew.ChargeResult[] memory r = renew.chargeMany(ids);
        assertEq(uint8(r[0]), uint8(Renew.ChargeResult.InsufficientAllowance));
    }

    // ================================================================ cancel / end

    function test_cancel_stopsChargesImmediately() public {
        uint256 subId = _subscribeAlice(12);
        vm.prank(alice);
        renew.cancel(subId);
        assertEq(uint8(renew.status(subId)), uint8(Renew.Status.Cancelled));
        vm.warp(_periodStart(subId, 1));
        vm.expectRevert(abi.encodeWithSelector(Renew.ChargeNotPossible.selector, Renew.ChargeResult.NotDue));
        renew.charge(subId);
        assertEq(renew.remainingCommitment(subId), 0);
    }

    function test_cancel_onlySubscriber() public {
        uint256 subId = _subscribeAlice(12);
        vm.prank(merchant);
        vm.expectRevert(Renew.NotSubscriber.selector);
        renew.cancel(subId);
    }

    function test_cancelBySig_gasless() public {
        uint256 subId = _subscribeAlice(12);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory sig = Sigs.sign(vm, aliceKey, Sigs.cancelDigest(renew, subId, deadline));
        vm.prank(relayer);
        renew.cancelBySig(subId, deadline, sig);
        assertEq(uint8(renew.status(subId)), uint8(Renew.Status.Cancelled));
    }

    function test_cancelBySig_rejectsOtherSigner() public {
        uint256 subId = _subscribeAlice(12);
        (, uint256 malloryKey) = makeAddrAndKey("mallory");
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory sig = Sigs.sign(vm, malloryKey, Sigs.cancelDigest(renew, subId, deadline));
        vm.expectRevert(Renew.InvalidSignature.selector);
        renew.cancelBySig(subId, deadline, sig);
    }

    function test_endByMerchant() public {
        uint256 subId = _subscribeAlice(12);
        vm.expectRevert(Renew.NotMerchant.selector);
        renew.endByMerchant(subId);
        vm.prank(merchant);
        renew.endByMerchant(subId);
        vm.warp(_periodStart(subId, 1));
        assertFalse(_isDue(subId));
    }

    function test_revokeAllViaPermitToZero_blocksRenewal() public {
        uint256 subId = _subscribeAlice(12);
        // "Revoke all" in the app: a gasless permit setting the allowance to 0.
        Renew.Permit memory p = _signPermit(aliceKey, alice, 0);
        MockUSD8(address(token)).permit(alice, address(renew), 0, p.deadline, p.signature);
        vm.warp(_periodStart(subId, 1));
        vm.expectRevert(
            abi.encodeWithSelector(Renew.ChargeNotPossible.selector, Renew.ChargeResult.InsufficientAllowance)
        );
        renew.charge(subId);
    }

    // ================================================================ fuzz

    /// @dev Whatever the timing of charge attempts, alice never pays more than one price per elapsed
    ///      period, never more than maxPeriods, and nothing after cancelling.
    function testFuzz_neverOvercharges(uint8 maxPeriods, uint32[8] memory gaps, uint8 cancelAt) public {
        maxPeriods = uint8(bound(maxPeriods, 1, 12));
        _fund(alice, 10_000e6);
        uint256 before = token.balanceOf(alice);
        uint256 subId = _subscribeAlice(maxPeriods);
        uint256 cancelStep = bound(cancelAt, 0, 8);
        uint256 paidAtCancel;

        for (uint256 i; i < 8; ++i) {
            if (i == cancelStep) {
                vm.prank(alice);
                renew.cancel(subId);
                paidAtCancel = before - token.balanceOf(alice);
            }
            vm.warp(block.timestamp + bound(gaps[i], 0, 2 * PERIOD));
            uint256[] memory ids = new uint256[](1);
            ids[0] = subId;
            renew.chargeMany(ids);
            renew.chargeMany(ids); // a second attempt in the same block changes nothing
        }

        uint256 paid = before - token.balanceOf(alice);
        Renew.Subscription memory s = renew.subscription(subId);
        uint256 elapsedPeriods = (block.timestamp - s.startAt) / PERIOD + 1;
        assertLe(paid, uint256(PRICE) * maxPeriods, "never more than signed periods");
        assertLe(paid, uint256(PRICE) * elapsedPeriods, "never more than one price per period");
        assertEq(paid % PRICE, 0, "always the exact price");
        if (cancelStep < 8) assertEq(paid, paidAtCancel, "nothing after cancel");
    }

    function _isDue(uint256 subId) private view returns (bool due) {
        (due,) = renew.isDue(subId);
    }
}
