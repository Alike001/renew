# Renew: design and UX

How Renew looks, feels and behaves. Product scope is in [SPEC.md](SPEC.md).

## 1. Design principles
1. **A bill, not a blockchain.** Every screen talks about money, dates and businesses ("20 tUSD8 every month, next on 8 Jan"). Hashes, nonces and gas stay one click away (an "On-chain proof" link), never in the main path.
2. **Show the promise before the signature.** Before anyone signs, a consent card states in plain words what the business can and can't take. After signing, the same card is the receipt.
3. **Every state has a colour, a sentence and a next step.** Nobody is left guessing what "PastDue" means or what to do about it.
4. **Proof is one tap away.** Every charge, failure, cancel and refusal links to the Aevum explorer.
5. **Mobile first.** The target subscriber is on a phone in Lagos; the business owner is on a laptop.

## 2. Visual language
- **Mood:** a calm, trustworthy bank statement, not a neon crypto dashboard. Lots of white space, one accent colour, numbers in a tabular monospace.
- **Colour (tokens):** `--ink` near-black text; `--paper` off-white background; one brand accent for actions; status colours: **Active** green, **Past due** amber, **Lapsed** slate, **Cancelled / Ended** neutral grey, **Refused on chain** red (used only for blocked attempts).
- **Type:** one humanist sans for text, one tabular mono for amounts, dates and addresses.
- **Motion:** only to explain. A renewal countdown ring, a timeline cell filling green when a charge lands, a refusal cell shaking once.
- **Dark mode** with the same tokens.
- **Accessibility:** WCAG AA contrast; status is never colour alone (always an icon + word); keyboard and screen-reader labels; 44px touch targets.

## 3. Core components
| Component | Purpose |
|---|---|
| **Plan card** | Business, plan name, price per period, period, grace, "cancel any time" |
| **Consent card** ("What you're agreeing to") | Max per period · how often · for how many periods · grace · the business can never take more, take twice, or take after you cancel. Doubles as the receipt |
| **Status pill** | Active / Past due / Lapsed / Cancelled / Ended, with icon + word |
| **Renewal timeline** | One cell per period: paid ✓, failed attempts •, recovered ↺, lapsed –, future ○. Tap a cell for its transactions |
| **Money calendar** | Upcoming renewals against wallet balance: "Short by 0.20 tUSD8 for Friday" |
| **Tx toast** | Pending → confirmed → failed, plain-language error, explorer link |
| **Proof drawer** | Contract, tx hash, block, event, decoded values, explorer link |
| **Refusal card** | Shows a blocked action and the on-chain reason ("Already paid this period", "Cancelled", "Price above the agent's limit") |
| **Countdown ring** | Time to next renewal (live demo plans renew every 3 minutes) |

## 4. Screens

### 4.1 Landing `/`
- Hero: *"Card declined? Pay with the dollars you already hold. Subscriptions that renew, in stablecoins."*
- Side by side: a declined naira-card renewal vs a Renew renewal on Aevum.
- 3 steps: Subscribe once → Renews by itself → Cancel in one tap.
- Live strip from the chain: subscriptions, renewals, revenue recovered, refusals.
- Two doors: **"I'm subscribing"** and **"I run a business"**. Plus **"Try it in 60 seconds, no wallet."**

### 4.2 Checkout `/pay/[planId]`
1. Plan card + consent card. The subscriber picks a commitment ("3 / 6 / 12 periods").
2. Connect wallet (or create an agent account, see 4.6).
3. One "Subscribe" button → wallet shows two signatures (mandate + permit), **no gas**.
4. Success: receipt, the timeline with period 1 paid, the next renewal date, "Manage in My subscriptions".
- States: wallet not connected · wrong network (one-click switch) · balance below first payment ("You need 0.10 tUSD8, you have 0.04") · signature rejected · relayer busy (retry) · plan paused.

### 4.3 My subscriptions `/me`
- Money calendar at the top (balance vs the next 30 days of renewals).
- One card per subscription: status pill, countdown, timeline, price, periods left, **Cancel** (one signature, no gas).
- **Revoke everything:** one signature sets the Renew allowance to 0.
- Receipts list, each with an explorer link; shareable receipt page `/receipt/[subId]/[period]`.
- Notification settings: in-app, Telegram; reminder language.

### 4.4 Business dashboard `/merchant`
- KPI row: monthly recurring revenue, active subscribers, renewals this period, **revenue recovered by retries**, churn.
- Plans: create (price, period, grace) with a live consent-card preview; copy the checkout link and the button snippet; pause.
- Subscribers table: status, next renewal, last attempt, lifetime paid; row → timeline.
- Activity feed: every charge / failure / recovery / cancel, live.
- Developers: API keys, webhook URL + secret, delivery log with retry, code snippets.

### 4.5 Demo business `/demo/writer`
A small "AI writing tool" whose Pro features unlock only while a Renew subscription is active. It shows a real integration: checkout button → webhook → access on, cancel → access off.

### 4.6 Agents `/agents`
- Create an agent account (no gas): owner policy form (approved businesses, max price per period, shortest period, max periods, max subscriptions, expiry, max allowance), rendered as a plain-language policy card.
- Fund it, see its subscriptions, **Revoke agent** (one signature).
- **Agent console:** the demo agent subscribes to the data feed, then is told to subscribe to something outside its policy, and the account refuses with the reason. Every step is shown with its transaction.

### 4.7 Try it `/try`
A guided, wallet-free tour on live Aevum using demo wallets: subscribe → watch a renewal land → drain the wallet → see the failure and the reminder → top up → recovered → cancel → **"Try to charge me now"** → refused on chain. Each step shows its explorer link.

### 4.8 Docs `/docs`
Quickstart, how it works, integration (button, API, webhooks), the agent account, security model, addresses, FAQ.

## 5. Plain-language copy (examples)
| Situation | Copy |
|---|---|
| Consent | "Writer Pro can take **up to 20 tUSD8 once a month** for **12 months**. It can never take more, take twice in a month, or take anything after you cancel." |
| Reminder | "Your Writer Pro renewal is on **Friday**. You're **4 tUSD8 short**. Top up before then to keep it running." |
| Failed charge | "We couldn't collect this month's 20 tUSD8 (balance too low). We'll try again tomorrow. Your access stays on until **Sunday**." |
| Recovered | "Paid. Writer Pro renewed after your top-up." |
| Lapsed | "This month wasn't paid in time, so it was skipped. You won't be charged for it later. Next renewal: 8 Feb." |
| Cancelled | "Cancelled. Nothing more can be taken, and that's enforced on chain." |
| Refused attempt | "Refused on chain: this subscription is cancelled." |
| Agent refused | "The agent wanted to subscribe to *Pro Max* (30 tUSD8/month). Its limit is 25. Refused." |

## 6. Notifications
In-app inbox for everything; Telegram for reminders, failures, recoveries and cancels. The billing assistant writes the wording (English, Pidgin, Yoruba, Hausa, French) from structured facts; it never decides amounts or timing.

## 7. Developer experience
- **Button:** `<script src=".../renew.js" data-plan="1">` renders "Subscribe with Renew".
- **REST:** plans, subscriptions, events; API key auth.
- **Webhooks:** HMAC-SHA256 signed, retried with backoff, delivery log.
- **MCP server:** `renew_list_plans`, `renew_subscribe`, `renew_my_subscriptions`, `renew_cancel`, so any AI agent can subscribe through its AgentAccount.
