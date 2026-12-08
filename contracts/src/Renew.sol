// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice FiatToken v2.2 permit with a `bytes` signature (ECDSA for wallets, ERC-1271 for smart accounts).
interface IPermitBytes {
    function permit(address owner, address spender, uint256 value, uint256 deadline, bytes calldata signature)
        external;
}

/// @title Renew
/// @notice Stablecoin subscriptions: a card on file for tUSD8.
///
///         A merchant publishes a plan (price per period, period length, grace window). A subscriber
///         signs one EIP-712 `Subscribe` mandate plus a token permit, off-chain and without gas, and
///         anyone (usually the merchant's relayer) submits them. The first period is charged at once.
///         After that, anyone may call `charge` when a period is due. The contract alone decides what
///         can be taken:
///           - exactly the price the subscriber signed, never more;
///           - at most once per period, and only inside that period's grace window;
///           - missed periods are never charged later (no back-charging);
///           - nothing after the signed number of periods, a cancel, or the merchant ending it.
///         The money stays in the subscriber's wallet until each charge.
///
/// @dev No owner, no admin, no upgrades. The protocol fee and its recipient are fixed at deploy.
///      Limits never rely on the ERC-20 allowance: the allowance is only a ceiling, and every rule is
///      enforced from this contract's own per-subscription state.
contract Renew is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------------------------------------------
    // Types
    // ------------------------------------------------------------------------------------------------

    struct Plan {
        address merchant; // may end subscriptions and pause the plan
        bool active; // inactive plans take no new subscribers; existing ones keep renewing
        address payout; // where the money goes
        uint32 period; // seconds per period
        uint32 grace; // seconds after a period starts during which it can still be charged
        uint128 price; // token units per period
    }

    struct Subscription {
        address subscriber;
        uint64 planId;
        uint32 maxPeriods; // signed by the subscriber: how many periods they agreed to pay for
        // --- slot 2
        address payout; // copied from the plan
        uint32 period; // copied from the plan
        uint32 grace; // copied from the plan
        uint32 paidThrough; // number of the next period that may be charged (periods < this are done)
        // --- slot 3
        uint128 price; // copied from the plan
        uint40 startAt;
        bool cancelled;
    }

    /// @notice The terms a subscriber signs. Every term is checked against the plan, so what was
    ///         shown and signed is exactly what can ever be charged.
    struct Mandate {
        address subscriber;
        uint256 planId;
        uint256 price;
        uint256 period;
        uint256 grace;
        uint256 maxPeriods;
        uint256 nonce;
        uint256 deadline;
    }

    /// @notice Optional token permit sent alongside a mandate.
    struct Permit {
        uint256 value;
        uint256 deadline;
        bytes signature; // empty = no permit, rely on an existing allowance
    }

    enum Status {
        None,
        Active, // the current period is paid
        PastDue, // the current period is unpaid but still inside its grace window
        Lapsed, // the current period is unpaid and its grace window has passed
        Cancelled,
        Ended // all signed periods are over, or the merchant ended it
    }

    enum ChargeResult {
        Charged,
        NotDue,
        InsufficientBalance,
        InsufficientAllowance,
        TransferFailed
    }

    // ------------------------------------------------------------------------------------------------
    // Constants and immutables
    // ------------------------------------------------------------------------------------------------

    bytes32 public constant SUBSCRIBE_TYPEHASH = keccak256(
        "Subscribe(address subscriber,uint256 planId,uint256 price,uint256 period,uint256 grace,uint256 maxPeriods,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant CANCEL_TYPEHASH = keccak256("Cancel(uint256 subId,uint256 deadline)");

    uint256 public constant MAX_FEE_BPS = 500; // 5%
    uint256 public constant MAX_PERIODS = 1000;
    uint256 public constant MIN_PERIOD = 60; // one minute, so demos can renew live

    IERC20 public immutable token;
    uint16 public immutable feeBps;
    address public immutable feeRecipient;

    // ------------------------------------------------------------------------------------------------
    // Storage
    // ------------------------------------------------------------------------------------------------

    uint64 public planCount;
    uint64 public subscriptionCount;

    mapping(uint256 planId => Plan) private _plans;
    mapping(uint256 subId => Subscription) private _subs;
    mapping(address subscriber => mapping(uint256 nonce => bool)) public nonceUsed;
    mapping(address subscriber => uint256) public subscriptionsOf;

    // ------------------------------------------------------------------------------------------------
    // Events (together they are the audit trail)
    // ------------------------------------------------------------------------------------------------

    event PlanCreated(
        uint256 indexed planId,
        address indexed merchant,
        address payout,
        uint256 price,
        uint256 period,
        uint256 grace,
        string metadata
    );
    event PlanActiveSet(uint256 indexed planId, bool active);
    event Subscribed(
        uint256 indexed subId,
        uint256 indexed planId,
        address indexed subscriber,
        uint256 price,
        uint256 period,
        uint256 grace,
        uint256 maxPeriods,
        uint256 startAt
    );
    event Charged(uint256 indexed subId, uint256 indexed periodIndex, address indexed subscriber, uint256 amount, uint256 fee);
    event ChargeFailed(uint256 indexed subId, uint256 indexed periodIndex, address indexed subscriber, ChargeResult reason);
    event Cancelled(uint256 indexed subId, address indexed by);
    event EndedByMerchant(uint256 indexed subId);

    // ------------------------------------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------------------------------------

    error ZeroAddress();
    error FeeTooHigh();
    error BadPlan();
    error PlanNotFound();
    error PlanInactive();
    error NotMerchant();
    error TermsMismatch();
    error BadMaxPeriods();
    error SignatureExpired();
    error NonceUsed();
    error InvalidSignature();
    error SubscriptionNotFound();
    error NotSubscriber();
    error AlreadyClosed();
    error ChargeNotPossible(ChargeResult reason);

    // ------------------------------------------------------------------------------------------------
    // Constructor
    // ------------------------------------------------------------------------------------------------

    constructor(IERC20 token_, uint16 feeBps_, address feeRecipient_) EIP712("Renew", "1") {
        if (address(token_) == address(0)) revert ZeroAddress();
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        if (feeBps_ > 0 && feeRecipient_ == address(0)) revert ZeroAddress();
        token = token_;
        feeBps = feeBps_;
        feeRecipient = feeRecipient_;
    }

    // ------------------------------------------------------------------------------------------------
    // Merchants
    // ------------------------------------------------------------------------------------------------

    /// @notice Publish a plan. Its price, period and grace can never change: a new price is a new
    ///         plan, and existing subscribers keep the terms they signed.
    function createPlan(address payout, uint128 price, uint32 period, uint32 grace, string calldata metadata)
        external
        returns (uint256 planId)
    {
        if (payout == address(0)) revert ZeroAddress();
        if (price == 0 || period < MIN_PERIOD || grace >= period) revert BadPlan();
        planId = ++planCount;
        _plans[planId] =
            Plan({merchant: msg.sender, active: true, payout: payout, period: period, grace: grace, price: price});
        emit PlanCreated(planId, msg.sender, payout, price, period, grace, metadata);
    }

    /// @notice Stop or resume taking new subscribers. Existing subscriptions are not affected.
    function setPlanActive(uint256 planId, bool active) external {
        Plan storage p = _plans[planId];
        if (p.merchant == address(0)) revert PlanNotFound();
        if (msg.sender != p.merchant) revert NotMerchant();
        p.active = active;
        emit PlanActiveSet(planId, active);
    }

    /// @notice The merchant stops a subscription (for example after a refund). No further charges.
    function endByMerchant(uint256 subId) external {
        Subscription storage s = _subs[subId];
        if (s.subscriber == address(0)) revert SubscriptionNotFound();
        if (msg.sender != _plans[s.planId].merchant) revert NotMerchant();
        if (s.cancelled) revert AlreadyClosed();
        s.cancelled = true;
        emit EndedByMerchant(subId);
    }

    // ------------------------------------------------------------------------------------------------
    // Subscribers
    // ------------------------------------------------------------------------------------------------

    /// @notice Create a subscription from a signed mandate and charge its first period.
    /// @dev Anyone may submit: the signatures are the consent, so a relayer can pay the gas.
    ///      The permit is optional and tolerates being front-run (someone else may have used it).
    function subscribe(Mandate calldata m, bytes calldata mandateSig, Permit calldata permit)
        external
        nonReentrant
        returns (uint256 subId)
    {
        Plan memory p = _plans[m.planId];
        if (p.merchant == address(0)) revert PlanNotFound();
        if (!p.active) revert PlanInactive();
        if (m.price != p.price || m.period != p.period || m.grace != p.grace) revert TermsMismatch();
        if (m.maxPeriods == 0 || m.maxPeriods > MAX_PERIODS) revert BadMaxPeriods();
        if (block.timestamp > m.deadline) revert SignatureExpired();
        if (nonceUsed[m.subscriber][m.nonce]) revert NonceUsed();
        if (!SignatureChecker.isValidSignatureNow(m.subscriber, hashMandate(m), mandateSig)) {
            revert InvalidSignature();
        }
        nonceUsed[m.subscriber][m.nonce] = true;

        if (permit.signature.length != 0) {
            try IPermitBytes(address(token)).permit(
                m.subscriber, address(this), permit.value, permit.deadline, permit.signature
            ) {} catch {} // already used by someone else: the allowance check below decides
        }

        subId = ++subscriptionCount;
        _subs[subId] = Subscription({
            subscriber: m.subscriber,
            planId: uint64(m.planId),
            maxPeriods: uint32(m.maxPeriods),
            payout: p.payout,
            period: p.period,
            grace: p.grace,
            paidThrough: 0,
            price: p.price,
            startAt: uint40(block.timestamp),
            cancelled: false
        });
        subscriptionsOf[m.subscriber]++;
        emit Subscribed(subId, m.planId, m.subscriber, p.price, p.period, p.grace, m.maxPeriods, block.timestamp);

        // The first period must be paid now, or there is no subscription.
        ChargeResult r = _charge(subId);
        if (r != ChargeResult.Charged) revert ChargeNotPossible(r);
    }

    /// @notice Cancel your own subscription. Takes effect at once.
    function cancel(uint256 subId) external {
        _cancel(subId, msg.sender);
    }

    /// @notice Cancel with a signature, so a relayer can do it for a subscriber who has no gas.
    function cancelBySig(uint256 subId, uint256 deadline, bytes calldata sig) external {
        if (block.timestamp > deadline) revert SignatureExpired();
        Subscription storage s = _subs[subId];
        if (s.subscriber == address(0)) revert SubscriptionNotFound();
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(CANCEL_TYPEHASH, subId, deadline)));
        if (!SignatureChecker.isValidSignatureNow(s.subscriber, digest, sig)) revert InvalidSignature();
        _cancel(subId, s.subscriber);
    }

    // ------------------------------------------------------------------------------------------------
    // Charging (permissionless)
    // ------------------------------------------------------------------------------------------------

    /// @notice Charge the current period of one subscription. Reverts with the reason if it can't.
    function charge(uint256 subId) external nonReentrant {
        if (_subs[subId].subscriber == address(0)) revert SubscriptionNotFound();
        ChargeResult r = _charge(subId);
        if (r != ChargeResult.Charged) revert ChargeNotPossible(r);
    }

    /// @notice Charge many subscriptions in one transaction. One failure never stops the batch:
    ///         a due period that can't be paid emits `ChargeFailed`, an on-chain record of the attempt.
    function chargeMany(uint256[] calldata subIds) external nonReentrant returns (ChargeResult[] memory results) {
        results = new ChargeResult[](subIds.length);
        for (uint256 i; i < subIds.length; ++i) {
            if (_subs[subIds[i]].subscriber == address(0)) {
                results[i] = ChargeResult.NotDue;
                continue;
            }
            results[i] = _charge(subIds[i]);
        }
    }

    function _charge(uint256 subId) private returns (ChargeResult) {
        Subscription storage s = _subs[subId];
        (bool due, uint256 k) = _due(s);
        if (!due) return ChargeResult.NotDue;

        address subscriber = s.subscriber;
        uint256 amount = s.price;
        if (token.balanceOf(subscriber) < amount) return _fail(subId, k, subscriber, ChargeResult.InsufficientBalance);
        if (token.allowance(subscriber, address(this)) < amount) {
            return _fail(subId, k, subscriber, ChargeResult.InsufficientAllowance);
        }

        // Effects before interactions: the period is marked paid first.
        s.paidThrough = uint32(k + 1);

        try token.transferFrom(subscriber, address(this), amount) returns (bool ok) {
            if (!ok) {
                s.paidThrough = uint32(k);
                return _fail(subId, k, subscriber, ChargeResult.TransferFailed);
            }
        } catch {
            s.paidThrough = uint32(k);
            return _fail(subId, k, subscriber, ChargeResult.TransferFailed);
        }

        uint256 fee = amount * feeBps / 10_000;
        token.safeTransfer(s.payout, amount - fee);
        if (fee != 0) token.safeTransfer(feeRecipient, fee);
        emit Charged(subId, k, subscriber, amount, fee);
        return ChargeResult.Charged;
    }

    function _fail(uint256 subId, uint256 k, address subscriber, ChargeResult reason) private returns (ChargeResult) {
        emit ChargeFailed(subId, k, subscriber, reason);
        return reason;
    }

    /// @dev Period k = (now - start) / period. It is due if: not cancelled, k < maxPeriods, not paid yet,
    ///      and now is inside its grace window. Because k comes from the clock, an earlier period can
    ///      never be charged once its window has passed.
    function _due(Subscription storage s) private view returns (bool, uint256 k) {
        if (s.cancelled || s.subscriber == address(0)) return (false, 0);
        k = (block.timestamp - s.startAt) / s.period;
        if (k >= s.maxPeriods || k < s.paidThrough) return (false, k);
        if (block.timestamp > uint256(s.startAt) + k * s.period + s.grace) return (false, k);
        return (true, k);
    }

    function _cancel(uint256 subId, address by) private {
        Subscription storage s = _subs[subId];
        if (s.subscriber == address(0)) revert SubscriptionNotFound();
        if (by != s.subscriber) revert NotSubscriber();
        if (s.cancelled) revert AlreadyClosed();
        s.cancelled = true;
        emit Cancelled(subId, by);
    }

    // ------------------------------------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------------------------------------

    function plan(uint256 planId) external view returns (Plan memory) {
        return _plans[planId];
    }

    function subscription(uint256 subId) external view returns (Subscription memory) {
        return _subs[subId];
    }

    function status(uint256 subId) public view returns (Status) {
        Subscription storage s = _subs[subId];
        if (s.subscriber == address(0)) return Status.None;
        if (s.cancelled) return Status.Cancelled;
        uint256 k = (block.timestamp - s.startAt) / s.period;
        if (k >= s.maxPeriods) return Status.Ended;
        if (k < s.paidThrough) return Status.Active;
        if (block.timestamp <= uint256(s.startAt) + k * s.period + s.grace) return Status.PastDue;
        return Status.Lapsed;
    }

    /// @notice Whether a charge would be attempted now, and for which period.
    function isDue(uint256 subId) external view returns (bool due, uint256 periodIndex) {
        return _due(_subs[subId]);
    }

    /// @notice When the next charge can happen (0 if none will). If a period is due now, returns its start.
    function nextChargeAt(uint256 subId) external view returns (uint256) {
        Subscription storage s = _subs[subId];
        if (s.subscriber == address(0) || s.cancelled) return 0;
        uint256 k = (block.timestamp - s.startAt) / s.period;
        uint256 n;
        if (k >= s.paidThrough && block.timestamp <= uint256(s.startAt) + k * s.period + s.grace) n = k;
        else n = k + 1 > s.paidThrough ? k + 1 : s.paidThrough;
        if (n >= s.maxPeriods) return 0;
        return uint256(s.startAt) + n * s.period;
    }

    /// @notice What this subscription can still take at most, if every remaining period is paid.
    function remainingCommitment(uint256 subId) external view returns (uint256) {
        Subscription storage s = _subs[subId];
        if (s.subscriber == address(0) || s.cancelled) return 0;
        uint256 k = (block.timestamp - s.startAt) / s.period;
        if (k >= s.maxPeriods) return 0;
        uint256 from = k < s.paidThrough ? s.paidThrough : k;
        // a lapsed current period can no longer be charged
        if (from == k && block.timestamp > uint256(s.startAt) + k * s.period + s.grace) from = k + 1;
        if (from >= s.maxPeriods) return 0;
        return (s.maxPeriods - from) * uint256(s.price);
    }

    function hashMandate(Mandate calldata m) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    SUBSCRIBE_TYPEHASH,
                    m.subscriber,
                    m.planId,
                    m.price,
                    m.period,
                    m.grace,
                    m.maxPeriods,
                    m.nonce,
                    m.deadline
                )
            )
        );
    }

    // solhint-disable-next-line func-name-mixedcase
    function DOMAIN_SEPARATOR() external view returns (bytes32) {
        return _domainSeparatorV4();
    }
}
