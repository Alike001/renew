# Renew: product spec

> Working name: **Renew**. Submission line: *"Renew: stablecoin subscriptions on QDay Aevum"*.
> Target: Aevum Builder Challenge #1. Submissions close **2026-12-11 08:00 UTC**.
> Research and evidence: `research/qday-io-org/` (CONTEXT.md, idea-validation.md).

---

## 1. The problem (what we defend)

**People who hold their dollars as stablecoins can't subscribe to anything with them, and the cards they'd use instead get declined.**

- **Subscriber side.** A Nigerian trying to pay ChatGPT Plus ($20/month, billed in USD) with a naira card gets declined most of the time. Banks cap or block naira cards on foreign-currency merchants ($20–50/month, often ₦0). The workaround, a virtual dollar card, fails at renewal when its balance is short. The same people already hold USD stablecoins (Nigeria: $92B crypto received in a year; stablecoins are 43% of Sub-Saharan volume, per Chainalysis). But a stablecoin can only be *sent*, never *charged*, so nothing renews by itself.
- **Business side.** A business selling to these customers has no "card on file" for stablecoins. It invoices by hand every month and loses customers whenever someone forgets. Failed payments already cause 20–40% of subscription churn (Recurly, $129B in 2025). Stripe built stablecoin subscriptions, but only for US merchants on Base/Polygon. Nothing exists on Aevum.
- **QDay itself** lists "Subscription: recurring pay via session-key limits per period" on its Phase 1.5 payment roadmap. It is not built yet.

Founder evidence: Ali's naira cards were repeatedly declined buying ChatGPT Plus.

## 2. The product in one paragraph

Renew is a **standing order for stablecoins** that the subscriber stays in control of. A business adds a "Subscribe with Renew" button. The subscriber signs **once**: "this business may take up to 20 tUSD8, once a month, for up to 12 months". Signing costs no gas. Every period, Renew's **billing assistant** collects the payment. If the wallet is short, it warns the subscriber before renewal day and retries during a grace window, so the plan doesn't just die. The **contract** enforces the rules no matter who calls it: never more than the agreed price, never twice in one period, never after cancel or expiry. Cancelling is one tap, with no gas. The money stays in the subscriber's wallet until each charge. AI agents can subscribe too, through a smart account whose owner limits what the agent may sign up for.

## 3. Users and real-life stories

| Who | Story |
|---|---|
| **Subscriber** (Tunde, Lagos) | Holds 60 tUSD8. Subscribes to a $20/month AI writing tool with one signature. It renews monthly. Two days before a renewal he's short, gets "Top up 4 tUSD8 before Friday", tops up, and it renews. Later he cancels with one tap, and the next charge is refused on-chain. |
| **Business** (Ada, design-tool startup) | Creates a plan "Pro, 20 tUSD8/month, 3-day grace". Shares a checkout link. Her dashboard: subscribers, monthly recurring revenue, renewed / past due / recovered / cancelled, each with explorer links. Her backend gets signed webhooks and unlocks access. |
| **AI agent** (a developer's research agent) | Its owner gives it a smart account: "may subscribe to plans up to 5 tUSD8/month from approved businesses, and may not hold more than 3 subscriptions". The agent subscribes to a data feed by itself. If it tries anything outside those limits, the account refuses to sign. |
| **QDay** | Gets a working reference for its roadmap's Subscription primitive on Aevum, generating real recurring tUSD8 volume. |

## 4. Features (all in scope)

### 4.1 Contracts (Solidity 0.8.24, `evm_version = shanghai`, no owner, no upgrades)

**`Renew.sol`**
- **Plans:** `createPlan(payout, price, period, grace, maxPeriods, metadataURI)` by a merchant. `setPlanActive(planId, bool)` only stops *new* subscriptions. Price and period can never change on a plan; a new price means a new plan plus re-consent.
- **Mandate (EIP-712, signed by the subscriber):** `Subscribe{planId, subscriber, price, period, maxPeriods, startAt, nonce, deadline}`. Terms are copied into the subscription at creation.
- **`subscribe(mandate, mandateSig, permitValue, permitDeadline, permitSig)`:** anyone can submit (the relayer pays gas). Verifies the mandate (EOA or ERC-1271 via `SignatureChecker`), calls tUSD8 `permit(... bytes signature)` (which supports smart accounts), creates the subscription, and charges period 0 immediately.
- **`charge(subId)` / `chargeMany(ids[])`:** permissionless. Charges period *k* only if `now ∈ [start + k·period, start + k·period + grace]`, *k* not yet paid, not cancelled, *k* < maxPeriods. Amount = locked price. Funds go to merchant payout (minus protocol fee).
- **`tryCharge`:** inside `chargeMany`, a failed `transferFrom` (insufficient balance or allowance) does **not** revert the batch. It emits `ChargeFailed(subId, period, reason)`, which gives an on-chain record of every retry.
- **States (view):** `Active`, `PastDue` (in grace, unpaid), `Lapsed` (grace passed, unpaid; the next period can still be charged, missed periods are **never back-charged**), `Cancelled`, `Ended`.
- **Cancel:** `cancel(subId)` by the subscriber, or `cancelBySig(Cancel{subId, nonce}, sig)` relayed gaslessly. Immediate.
- **Merchant cancel:** a merchant can end a subscription (refund flow out of contract scope).
- **Protocol fee:** `feeBps` (e.g. 50 = 0.5%) and `feeRecipient`, both immutable. This is the business model.
- **Events:** `PlanCreated`, `Subscribed`, `Charged(subId, period, amount, fee)`, `ChargeFailed`, `Cancelled`, `Ended`. Together they are the audit trail.
- **Allowance safety:** tUSD8 has one allowance per (owner, spender). The frontend sets the permit value to the *sum of remaining commitments* (price × remaining periods across the user's active subscriptions); the contract never relies on allowance for limits, only its own per-subscription accounting. "Revoke all" = a gasless permit to 0.

**`AgentAccount.sol`** (smart account for AI agents)
- Owner (a human EOA) plus one **agent key** with a policy: `maxPricePerPeriod`, `maxActiveSubs`, `allowedMerchants[]`, `expiresAt`, `revoked`.
- `isValidSignature` (ERC-1271) returns valid for a Renew mandate or tUSD8 permit **only if** it was signed by the owner, or by the agent key *within policy*. The account parses the EIP-712 payload to check price, merchant and count.
- Owner actions: deposit/withdraw tUSD8, update policy, revoke agent instantly, cancel any subscription. Every owner action also works **by signature** (`executeBySig`), so the owner needs no gas either.
- **`AgentAccountFactory`**: the relayer deploys accounts (CREATE2). The address commits to owner + starting policy + merchant list, so nobody can deploy an account at "your" address with a different policy.
- The agent never holds funds and never needs gas. Compromise of the agent key → at most the policy limits.

**Tests:** Foundry unit tests, **fork tests against the real tUSD8** (chain 440050 fork), and invariant/fuzz tests:
- never charges more than price per period
- never charges a period twice
- never charges after cancel, expiry or maxPeriods
- never back-charges missed periods
- ERC-1271 agent limits hold
- Shanghai opcode check

### 4.2 Billing assistant (Node/TypeScript service)
- **Scheduler:** finds due subscriptions (indexed state), calls `chargeMany` in batches. Idempotent: (subId, period) is the key, and on-chain state is the source of truth.
- **Retries:** on `ChargeFailed`, retries on a schedule inside the grace window (e.g. +1h, +12h, +48h; compressed for demo plans), then marks `Lapsed`.
- **Pre-renewal check:** N hours before renewal, compares wallet balance and allowance with upcoming charges and sends a "top up X by <date>" notice.
- **Async-safe:** handles RPC resets (retry/backoff), waits for receipts, reconciles after crashes, and uses a nonce manager for its own sender key.
- **Notifications:** in-app inbox plus a Telegram bot (optional per user).
- **Plain-language messages:** an LLM writes the reminder and status text from structured facts. It **cannot** move money; it only phrases what the deterministic code decided.

### 4.3 Relayer + merchant API
- **Gasless relay:** `subscribe`, `cancelBySig` and revoke-permit only, on the Renew contract only. Simulate before sending, rate-limit, daily cap, refuse anvil keys (hardened pattern from the starter kit).
- **Merchant REST API:** create plan, list subscribers, subscription status, events.
- **Webhooks:** HMAC-signed `subscription.created | charge.succeeded | charge.failed | subscription.past_due | subscription.lapsed | subscription.cancelled`, with retry and delivery log.
- **Indexer:** explorer API for history, plus RPC top-up for the latest blocks (`getLogsChunked` fallback).

### 4.4 Web app (Next.js, wagmi/viem, mobile-first)
1. **Landing:** the declined-card story, how it works in 3 steps, live stats from the chain.
2. **Hosted checkout `/pay/[planId]`:** plan card, "what you're agreeing to" in plain words (max per month, how many months, cancel any time), one typed-data signature plus permit, 0 gas, success with explorer link.
3. **Subscriber portal `/me`:** every subscription, next renewal, amount, balance vs upcoming total ("short by 4 tUSD8 for Friday"), receipts, one-tap cancel, revoke all, the agent account's policy and its subscriptions.
4. **Merchant dashboard `/merchant`:** create plans, checkout links, subscribers table, MRR, renewal / failed / recovered / churn charts, event timeline, webhook settings and delivery log, API keys.
5. **Demo business:** a small sample service (e.g. "an AI writing tool") whose content unlocks only while the Renew subscription is active, to show a real integration.
6. **Agent page:** set up an agent account and policy, run the demo agent that subscribes to a data feed, and watch an out-of-policy subscription get refused.
7. **Docs page.**
- States always visible: pending → confirmed → failed, with plain-language errors ("Not enough tUSD8. You need 4 more by Friday.").

### 4.5 Demo design
Plans with **short periods** (e.g. 3 minutes, grace 2 minutes) so renewals, failures, recovery and lapse happen live on Aevum during a 3–5 minute video. Every step shows its transaction hash and explorer link.

## 5. Judging criteria → features

| # | Criterion | Where we score |
|---|---|---|
| 1 | UX and presentation | 1-signature, 0-gas subscribe; plain-language "what you're agreeing to"; balance-vs-renewal warnings; mobile; declined-card story pitch |
| 2 | Demo | Live: subscribe → renew → short wallet → ChargeFailed on-chain → reminder → top-up → recovered → cancel → charge refused → agent out-of-policy refused, all on Aevum with explorer links |
| 3 | Documentation | README with architecture diagram, env tables, addresses, merchant API + webhook examples, known limits, roadmap |
| 4 | Innovation | Card-on-file for stablecoins on Aevum; contract-bounded billing assistant; agent subscriptions governed by an ERC-1271 policy account. No rival builds this |
| 5 | Technical quality / platform | EIP-712 mandates, tUSD8 v2.2 permit (incl. ERC-1271), per-period limits, expiry, revoke; batch charging without reverts; idempotent retries; fork + invariant tests |
| 6 | Real-world utility | Businesses selling to stablecoin holders (AI tools, SaaS, creators, schools, gyms); 0.5% fee per charge; path to QDay's Payment Gateway "Subscription" and mainnet USD8 |
| 7 | Safety and controls | Signed max price, once per period, max periods, instant cancel/revoke, no back-charging, agent policy limits, no admin keys, full on-chain audit trail |

## 6. Architecture

```
 Subscriber wallet / AgentAccount (ERC-1271)
      │ signs Subscribe mandate + tUSD8 permit (off-chain, 0 gas)
      ▼
 Relayer API ──subscribe()/cancelBySig()──▶ Renew.sol ──transferFrom──▶ merchant payout (+ fee)
                                               ▲  events (Charged, ChargeFailed, …)
 Billing assistant ──chargeMany() on schedule──┘        │
      │ reminders (in-app, Telegram)                     ▼
      └──────────── Indexer (explorer API + RPC) ──▶ Web app, merchant API, signed webhooks
```

## 7. Platform facts we rely on (verified 2026-12-07)
- Aevum testnet chain 44005, RPC `https://rpc-test.qday.info`, Shanghai EVM, legacy tx, 1 gwei priority fee, 1,000-block log cap.
- tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483` = FiatToken **v2.2** (impl `0xd6be708f41b07b2f4a7b48889b8e16626e317597`): `permit` with v,r,s **and** with `bytes` (ERC-1271), EIP-3009, domain `tUSD8` / `2`, 6 decimals.
- Explorer verification works (`--verifier blockscout`).

## 8. Open items to verify on day 1
- Fork test: permit via `bytes` signature from an ERC-1271 contract on tUSD8 v2.2.
- Gas of `chargeMany` for 20–50 subscriptions; pick the batch size.
- Testnet funds: deployer, relayer and billing-assistant keys need tQDAY (Discord faucet); demo wallets need tUSD8.

## 9. Build plan (all features)
| When (UTC) | Work |
|---|---|
| Dec 8 | Renew.sol + AgentAccount.sol, unit/fork/invariant tests, deploy + verify on Aevum |
| Dec 9 | Relayer, indexer, billing assistant (retries, reminders), merchant API, webhooks |
| Dec 10 | Web app: checkout, subscriber portal, merchant dashboard, demo business, agent page |
| Dec 10 night | End-to-end runs on Aevum, polish, README + diagrams |
| Dec 11 by 06:00 | Demo video, DoraHacks submission (2h before close) |

Credit: based on the Aevum Starter Kit (MIT, PQA Labs); contract design informed by coinbase/spend-permissions (MIT).
