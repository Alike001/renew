<p align="center">
  <a href="https://renew.iamalikex.tech">
    <img src=".github/assets/hero.webp" width="960" alt="Renew's home page. Headline: Subscriptions that don't need a card. A phone shows two bank alerts declining a USD 20 charge on naira cards, then Renew renewing a subscription from a stablecoin wallet with its transaction, then a reminder in Pidgin" />
  </a>
</p>

<h1 align="center">Renew</h1>
<p align="center"><b>Subscriptions that don't need a card.</b><br/>
Recurring billing in stablecoins on QDay Aevum. A business lists a plan; its customer signs one capped approval from their own wallet. Renew charges each period by itself, warns the customer before they run short, retries, and stops the second they cancel. The contract makes sure no business ever takes more than was agreed, and AI agents can subscribe only inside the rules their owner set.</p>

<p align="center">
  <a href="https://renew.iamalikex.tech/try"><b>Try it as a customer, no wallet</b></a>
  &nbsp;·&nbsp;
  <a href="https://youtu.be/NU_ZnAqYr8I"><b>Demo video</b></a>
  &nbsp;·&nbsp;
  <a href="https://renew.iamalikex.tech/proof"><b>Proof</b></a>
  &nbsp;·&nbsp;
  <a href="https://renew.iamalikex.tech/docs"><b>Docs</b></a>
  &nbsp;·&nbsp;
  <a href="https://renew.iamalikex.tech/merchant?address=0xA25466B5b01C8398760f97047530922B4A1c9284"><b>Business dashboard</b></a>
  &nbsp;·&nbsp;
  <a href="mcp/README.md"><b>MCP server</b></a>
</p>

Built for **Aevum Builder Challenge #1** (QDay × DoraHacks) · track **Decentralized Payments**. Jump to [how Renew meets the judging criteria](#how-renew-meets-the-hackathon).

## At a glance

| | |
|---|---|
| **What it is** | Recurring billing for businesses, paid in stablecoins, with **no card anywhere**. The customer signs a bounded mandate (this price, this often, at most this many times) from their own wallet; the business collects on it; the Renew contract enforces it. Renew is not a card and issues no card numbers |
| **Who it's for** | Businesses that lose customers on renewal day because their cards fail (African SaaS, creators, schools, agencies; Nigeria first) · their customers, who already hold dollars as stablecoins · developers giving AI agents a budget |
| **Why it fits QDay** | QDay's own [payment roadmap](https://github.com/qday-io/qday-wiki/blob/main/guide/handbook/roadmap/payment-roadmap/index.md) plans **Subscriptions**, **signed Webhooks** and **agent spending limits** for its Phase 1.5 mainnet (Q1 2027). Renew runs all three on Aevum today ([details](#where-renew-fits-qdays-roadmap)) |
| **Getting in** | [/try](https://renew.iamalikex.tech/try) runs a whole subscription life with a throwaway wallet in about 4 minutes. With your own wallet: two signatures, no gas. No tUSD8? **Your first one is on us**: Renew sends a new wallet a starter balance, once. Customers find a business on [/explore](https://renew.iamalikex.tech/explore) or its own plans page, a plan's pay link, a two-line website button, or the API |
| **Safety** | Never more than the signed price, never twice in a period, never after cancel, never past the agreed periods, no back-charging. Each rule has a test that tries to break it ([SECURITY.md](docs/SECURITY.md)) |
| **AI agents** | An ERC-1271 account per agent, with its own balance and a policy: top price, periods, number of subscriptions, expiry. The account checks the policy on every signature. Works in Claude through the [Renew MCP server](mcp/README.md) |
| **Aevum pieces** | tUSD8 `permit` (EIP-2612 and its ERC-1271 `bytes` form), EIP-3009 `transferWithAuthorization`, EIP-712 mandates, CREATE2 agent accounts, the Aevum explorer's decoded errors ([Built on Aevum](#built-on-aevum)) |
| **Proof** | Verified contracts on Aevum testnet, 140+ renewals nobody clicked, 13 failed payments recovered, a refused charge you can open, an agent run through MCP ([Proof](#proof)) · 46 contract tests (fuzzing included) plus 4 against the real tUSD8 on a fork, 24 unit tests, 8 end-to-end tests |
| **Live** | App at [renew.iamalikex.tech](https://renew.iamalikex.tech) (Vercel) · API on Cloudflare Workers + D1 · a heartbeat subscription renews every 30 minutes, so there's always a recent renewal to look at |

## The problem

This happened to the person who built Renew. Ali, a developer in Ogun State, Nigeria, went to pay for a dollar subscription with his naira debit card: declined. A second bank's card: declined. A third: declined. There was money on all of them. It wasn't the money, it was the card rails:

- **Most Nigerian banks cap foreign card spending at $20–$50 a month**, and some at zero ([apoints.us, 2026](https://apoints.us/blog/virtual-dollar-card-nigeria-subscriptions-netflix-spotify-chatgpt); [evertry.co, 2026](https://evertry.co/blog/how-to-pay-for-spotify-premium-in-nigeria)).
- International payments are **off by default**, and **Verve cards can't reach foreign merchants** at all ([daya.co, 2026](https://daya.co/blog/how-to-pay-for-netflix-from-nigeria)).
- **$1 pre-authorisation checks fail, and some merchants block Nigerian card BINs** ([apoints.us](https://apoints.us/blog/virtual-dollar-card-nigeria-subscriptions-netflix-spotify-chatgpt)).
- When the balance is short on the day, the renewal fails and the subscription stops, with no warning beforehand ([lint.finance, 2026](https://www.lint.finance/blog/7066-how-to-pay-for-netflix-in-nigeria)).

"ChatGPT Plus is the single most common reason Nigerians get a virtual card in 2026", and virtual dollar cards are fragile in a different way: each one rents a card partner abroad, and the partner can switch it off. In July 2022 one partner did, and the virtual dollar cards of **Barter, Eversend, Busha, Payday and GetEquity stopped within days**; users were told to unlink every recurring payment ([BusinessDay](https://businessday.ng/technology/article/why-fintechs-are-shutting-down-virtual-dollar-cards-in-nigeria), [Business Post](https://businesspost.ng/economy/nigerians-opt-for-alternatives-as-fintechs-halt-virtual-dollar-cards)). Meanwhile, many of the same people already hold dollars as stablecoins: they buy USDT or USDC with naira by bank transfer on a local exchange (Quidax and Busha hold provisional SEC licences) and keep them in their own wallet. But on-chain there is **no way to pay a subscription automatically**. You either pay by hand every month, or sign an unlimited approval and trust the business.

<p align="center"><img src=".github/assets/problem.webp" width="900" alt="The story section of Renew's home page: three naira cards stamped DECLINED with money on each, and a line-drawn person reacting: Declined? There's money on it!" /></p>

### Why not just build another dollar card?

We considered it. A virtual card needs an issuing partner, a card network and a bank, and any of the three can switch it off, which is what happened in 2022. It would also keep every limit the card rails have. Renew removes the card from the subscription instead: the customer's wallet, the business's wallet, and a contract both can read. The trade-off is that the business has to accept Renew, the way it adds a payment link. That is the market Renew starts with: businesses that already lose paying customers on renewal day, and want them back.

**Others building this.** The model is proven: Stripe launched stablecoin subscriptions from the customer's wallet in October 2025, but only for US businesses, and its docs still call it a private preview ([Papaya comparison, 2026](https://papaya.finance/blog/recurring-crypto-payments-options-compared)). Loop Crypto and BoomFi sell crypto billing to businesses on Ethereum and Solana. None of them runs on QDay, and none of them warns the customer in their own language before a renewal they can't cover, or records failures and recoveries on chain. Renew does all three, for the businesses those tools don't reach.

## The idea

Renew turns a subscription into a **signed, bounded mandate** that the chain enforces:

1. **Subscribe once.** You sign the mandate (plan, price, period, how many periods, deadline) and a tUSD8 permit for exactly price × periods. Renew's relayer submits it and pays the gas, and the first period is paid in the same transaction.
2. **It renews by itself.** Renew's billing assistant charges each period when it's due. Anyone may call `charge()`, but the contract only lets it take what you signed, once per period.
3. **Short? Warned, kept on, retried.** You're told before a renewal you can't cover. A failed charge is recorded on chain (`ChargeFailed`), your access stays on through the grace window, and the charge is retried. Top up and it's **recovered**. If the window passes, that period is skipped for good: no debt builds up.
4. **Cancel in one tap.** One signature, relayed for you. From that block on, the contract refuses every charge, and you can watch it refuse.

## One real subscription

The live tour ran subscription #4 on production. Every step happened on Aevum testnet:

<p align="center"><img src=".github/assets/lifecycle.webp" width="900" alt="The 'One real subscription, start to finish' section: six steps on the left, and a standing-order receipt for subscription #4 printing each step with its transaction on QDay Aevum" /></p>

<p align="center"><img src=".github/assets/business.webp" width="900" alt="The business dashboard for the demo business Quill: monthly recurring revenue, paying subscribers, collected, and revenue recovered by retries; a 14-day collections chart; a ledger of payments that renewed by themselves, failed or were recovered, each linked to its transaction" /></p>
<p align="center"><sub>The business side: <a href="https://renew.iamalikex.tech/merchant?address=0xA25466B5b01C8398760f97047530922B4A1c9284">a live dashboard</a> with a payments ledger, filters and CSV export.</sub></p>

| Step | What happened | Transaction |
|---|---|---|
| 1 | Subscribed with two signatures; first period paid; no gas | [`0x4b6260e9…`](https://explorer-test.qday.info/tx/0x4b6260e9d70cfc671665644bd2faedd86cec8e550ba220ea31d0e4aaaecea108) |
| 2 | Renewed by itself, one minute later | [`0x6eb55091…`](https://explorer-test.qday.info/tx/0x6eb5509168f926ff3db73cec22d3e74c466b7dfb2c405e364b4542a400f9dd36) |
| 3 | Wallet empty: `ChargeFailed(InsufficientBalance)` recorded, notice sent, access kept | [`0x1f9e6574…`](https://explorer-test.qday.info/tx/0x1f9e65740a0559c2c8257f2dc4091a6ca780fa57207f30f08b0516b33d1db0dc) |
| 4 | Topped up, then **recovered** | [`0xa85a76f3…`](https://explorer-test.qday.info/tx/0xa85a76f3be24e8fabe12de795422e88d67770070bdf42a84a48c1348cc24c511) |
| 5 | Cancelled with one signature, no gas | [`0x190c24a6…`](https://explorer-test.qday.info/tx/0x190c24a61c95e73b7feeedee8a1ff5d32831f3470565ee0839f1f8995095df20) |
| 6 | A charge sent after the cancel was **refused**; the explorer decodes it as `ChargeNotPossible(1)` | [`0xbbf44342…`](https://explorer-test.qday.info/tx/0xbbf443420b02e736f97a1409825cbe1e8158d1158ed1f784ac058ebb61852276) |

## Try it in 4 minutes

1. **[/try](https://renew.iamalikex.tech/try)**: press **Start the live tour**. Renew makes a fresh wallet for you and subscribes it to a plan that renews every 90 seconds. Watch the subscription fill in as it renews, fails, recovers, closes, and finally refuses a charge. Every step links to the explorer.
2. **[/pay/4](https://renew.iamalikex.tech/pay/4)**: subscribe to *Quill Pro* with your own wallet (MetaMask, Rabby…). No tUSD8? Press **Send me 0.20 tUSD8**, once per wallet. Then open **[Quill](https://renew.iamalikex.tech/demo/writer)**, a demo app that unlocks while your subscription is paid.
3. **[/me](https://renew.iamalikex.tech/me)**: your subscriptions, a money calendar, notices in five languages, and buttons to cancel, pay now or revoke everything.
4. **[/merchant](https://renew.iamalikex.tech/merchant?address=0xa0B792832d2edc5Ba2E2Aa169f21d6F388C17236)**: the demo business's MRR, subscribers and **revenue recovered by retries**. Connect your own wallet to create a plan, and get a pay link, a button, a webhook and an API key.
5. **[/agents](https://renew.iamalikex.tech/agents)**: give an agent its own account and rules. Ask it to subscribe to something cheap (approved) and to something expensive (refused, with the reason).

## Demo video

**[Watch the demo on YouTube](https://youtu.be/NU_ZnAqYr8I)** (3:51). Under four minutes, all real footage from Aevum testnet: why naira cards fail on renewal day, a whole subscription life on the live tour (renew, fail, recover, cancel, refused charge), a wallet checkout and Quill unlocking, Explore and the business dashboard, signed webhooks, an agent account subscribing inside its limit and refused over it, then the proof page and the tests.

## How it works

```mermaid
flowchart LR
  U[Subscriber wallet] -- "2 signatures: mandate + permit" --> W[Web app<br/>Next.js on Vercel]
  AG[AI agent via MCP] -- "agent-signed mandate + permit" --> API
  W -- "/api rewrite" --> API[Renew API<br/>Cloudflare Worker + D1]
  API -- "relayer pays gas" --> R[(Renew contract<br/>Aevum testnet)]
  R -- "ERC-1271 isValidSignature" --> AA[(AgentAccount<br/>owner policy)]
  R -- "permit / transferFrom" --> T[(tUSD8)]
  CRON[Billing assistant<br/>every 30 s] -- "chargeMany, retries" --> R
  R -- "events" --> IDX[Indexer] --> DB[(D1)]
  DB --> N[Notices in 5 languages] & WH[Signed webhooks] --> M[Business]
```

- **Periods come from the clock.** Period *k* starts at `start + k·period` and can be charged once, only inside its grace window. A missed period is skipped for good: **no back-charging**.
- **`chargeMany` never reverts the batch.** A due period that can't be paid emits `ChargeFailed(reason)`, so failures are on-chain records and one bad wallet can't block everyone else.
- **The billing assistant is a convenience, not a trust assumption.** Anyone can call `charge()`, and `cancel()` works directly or by signature. If Renew's servers vanish, anyone can keep subscriptions running, and subscribers can still cancel.
- Billing decisions use the **chain's clock**, and each charge is confirmed with an `isDue` multicall before it's sent. The relayer simulates every call first and explains reverts in plain language.

More detail: [ARCHITECTURE.md](docs/ARCHITECTURE.md) · [API.md](docs/API.md) · [SECURITY.md](docs/SECURITY.md) · [DESIGN.md](docs/DESIGN.md) · [ROADMAP.md](docs/ROADMAP.md)

## Built on Aevum

| Piece | The job it does in Renew |
|---|---|
| **tUSD8** (FiatToken v2.2, 6 decimals) | The money: every price, charge, fee and balance |
| **tUSD8 `permit`** (EIP-2612) and **`permit(bytes)`** (ERC-1271) | One signature approves exactly the commitment, price × periods, never an unlimited amount. Agent accounts sign permits too |
| **tUSD8 `transferWithAuthorization`** (EIP-3009) | The owner funds an agent account by signature, with no gas |
| **EIP-712** | The subscribe and cancel mandates: what the subscriber reads in the wallet is what the contract enforces |
| **ERC-1271 smart accounts** | `AgentAccount` checks its owner's policy inside `isValidSignature`, so both Renew and tUSD8 enforce it |
| **CREATE2** | `AgentAccountFactory` makes an agent's account at an address known before it exists, gasless through the relayer |
| **Aevum explorer** (Blockscout) | Custom errors decode on the explorer, so a refused charge reads `ChargeNotPossible(reason)`. Every screen links its transactions |
| **Aevum testnet** (chain 44005, legacy gas) | Runs the contracts, the relayer and billing wallets, and the heartbeat subscription |

## Everything Renew does

<details>
<summary><b>For subscribers</b></summary>

- Every subscription as one clear slip: business, price, period, how many periods, and live pips for paid, recovered, due, failing and skipped periods ([`RenewCard.tsx`](web/src/components/RenewCard.tsx), [`SubCard.tsx`](web/src/components/SubCard.tsx)).
- Gasless subscribe, cancel, pay now and revoke-all; the permit only covers the commitment ([`actions.ts`](web/src/lib/actions.ts), [`relayer.ts`](services/src/relayer.ts)).
- A money calendar for the next 30 days, with a warning when the balance won't cover a renewal ([`me/page.tsx`](web/src/app/me/page.tsx)).
- Notices before and after each renewal, in English, Nigerian Pidgin, Yoruba, Hausa and French ([`wording.ts`](services/src/wording.ts)). Other languages are rewritten by a free model on Cloudflare Workers AI (Llama 3.3 70B), behind a check that every amount and date survives exactly; otherwise the template is sent. Claude is used instead if an API key is set.
- A Telegram bot, [@renew_aevum_bot](https://t.me/renew_aevum_bot): link it from My subscriptions with one signature, get every notice with its transaction and a **Top up and pay now** button, and send `/subs` to see what renews when ([`api.ts`](services/src/api.ts), [`notify.ts`](services/src/notify.ts)).
- Starter balance: a wallet with no tUSD8 gets enough for a first payment and a renewal, once ([`starter.ts`](services/src/starter.ts)).
- A wallet-free tour that runs a whole subscription life with real transactions ([`tour.ts`](services/src/tour.ts), [`try/page.tsx`](web/src/app/try/page.tsx)).
</details>

<details>
<summary><b>For businesses</b></summary>

- Create, pause and resume plans; end a subscription, but never raise its price ([`Renew.sol`](contracts/src/Renew.sol)).
- Pay links and a two-line button: `<script src="https://renew.iamalikex.tech/button.js" data-plan="4" async></script>` ([`button.js`](web/public/button.js)).
- A dashboard: MRR, subscribers by status, collected, fees, **revenue recovered by retries**, a 14-day chart, a subscriber table and activity ([`merchant/page.tsx`](web/src/app/merchant/page.tsx)).
- Sign-in with the wallet (EOA or ERC-1271), API keys, HMAC-signed webhooks with retries and a delivery log, and an access check API ([API.md](docs/API.md), [`webhook-server.ts`](examples/src/webhook-server.ts)).
</details>

<details>
<summary><b>For AI agents</b></summary>

- `AgentAccount`: owner + agent key + policy (max price, min period, max periods, max subscriptions, max allowance, expiry, approved businesses). It's checked in `isValidSignature` for mandates, permits and cancels ([`AgentAccount.sol`](contracts/src/AgentAccount.sol)).
- `checkAgentSignature` returns a reason, so an agent learns *why* it was refused before anything is sent.
- The owner revokes the agent with one signature (`executeBySig`, gasless) and funds the account by EIP-3009.
- [MCP server](mcp/README.md) with five tools: `renew_list_plans`, `renew_account`, `renew_subscribe`, `renew_my_subscriptions` and `renew_cancel`. Tested live with Claude: it subscribed inside the policy, was refused "price above limit" outside it, and cancelled.
</details>

<details>
<summary><b>Under the hood</b></summary>

- Indexer over `eth_getLogs` in 1000-block chunks, one confirmation, idempotent by (block, log index) ([`indexer.ts`](services/src/indexer.ts)).
- Billing: due periods from the chain's clock, a retry backoff of `clamp(grace/4, 30 s, 6 h)`, an `isDue` multicall, and `chargeMany` in batches of 40 ([`billing.ts`](services/src/billing.ts)).
- Webhooks: HMAC-SHA256, retried after 30 s, 2 min, 10 min, 1 h, 6 h and 24 h ([`webhooks.ts`](services/src/webhooks.ts)).
- One Hono app runs on Cloudflare Workers (D1) and on Node (a D1 shim over `node:sqlite`) for local runs and tests ([`node.ts`](services/src/node.ts)).
</details>

<p align="center"><img src=".github/assets/agents.webp" width="900" alt="The AI agents page: an agent account is a small smart wallet that checks every signature against the owner's policy, with the MCP config to use it from Claude" /></p>

## Where Renew fits QDay's roadmap

QDay's [payment roadmap](https://github.com/qday-io/qday-wiki/blob/main/guide/handbook/roadmap/payment-roadmap/index.md) describes the pieces of its Phase 1.5 payment network, due on mainnet in Q1 2027. Renew is a working version of three of them on Aevum today, so it can move to the official SDK, paymaster and session keys as they ship.

| QDay Phase 1.5 piece | What QDay plans | What Renew runs on Aevum today | When QDay ships it |
|---|---|---|---|
| **Subscription** | "Recurring pay via session-key limits per period" | A signed mandate per subscription: price, period, how many periods, enforced by `Renew.sol` with on-chain failure records, grace and recovery | Move the same limits into QDay session keys |
| **Webhooks** | "Signed notifications when an invoice pays or a stream stops" | HMAC-signed `charge.succeeded`, `charge.failed`, `charge.recovered`, `subscription.cancelled` and more, retried with backoff | Same events, emitted from the gateway |
| **Agent payment** | "Session key: max per payment, max per day, allowlisted payees, expiry" | `AgentAccount`: top price, periods, number of subscriptions and expiry, checked in ERC-1271 on every signature | Express the policy as an Aevum session key |
| **USD8** | Primary currency for commerce and agents | Every price and charge is in tUSD8, using its `permit` and EIP-3009 | Mainnet USD8 |
| **Paymaster** | Pay fees in USD8 instead of holding QDAY | Renew's relayer pays gas today, so customers never need tQDAY | Swap the relayer for the paymaster |
| **Native PQC accounts** | Same payment APIs on quantum-resistant accounts (Phase 2) | Mandates are plain EIP-712 and verified through ERC-1271, so a PQC account works with Renew unchanged | No change to Renew |

## How Renew meets the hackathon

| Criterion | How Renew meets it | Check it here |
|---|---|---|
| **UX and presentation** | A story-led home page from a real decline, a wallet-free tour, a two-signature checkout with a live preview of what you agree to, a business dashboard with a payments ledger, filters and CSV export, a starter balance for empty wallets, plain-language errors and refusal reasons, notices in five languages, phone and desktop | [/try](https://renew.iamalikex.tech/try) · [/pay/4](https://renew.iamalikex.tech/pay/4) |
| **Demo** | The core flow and the edge cases, on testnet: renewal, failure, recovery, cancel, a refused charge, an agent refused by its policy. Every step shows its hash and links to the explorer | [Proof](https://renew.iamalikex.tech/proof) · [Demo video](#demo-video) |
| **Documentation** | This README, architecture with workflows, API and webhooks, a security model mapped to tests, env vars, addresses, repro steps, honest limits, a roadmap | [docs/](docs) |
| **Innovation** | Recurring payments as a bounded mandate with clock-derived periods, on-chain failure records and recovery. Agent accounts whose policy is enforced inside ERC-1271 by both Renew and tUSD8. A charge refused on chain that anyone can open | [`Renew.sol`](contracts/src/Renew.sol) · [`AgentAccount.sol`](contracts/src/AgentAccount.sol) |
| **Technical quality and platform integration** | Smart accounts (ERC-1271), scoped agent keys with expiry and spend caps, tUSD8 permit, permit(bytes) and EIP-3009. A simulate-then-send relayer with nonce retries, async confirmations, an idempotent indexer, and 46 + 24 + 8 tests including fuzzing and an Aevum fork with the real tUSD8 | [SECURITY.md](docs/SECURITY.md) · [`contracts/test`](contracts/test) |
| **Real-world utility** | An audience with real demand: businesses whose customers' cards fail on renewal day, those customers, and agent builders. Business model: a fee per charge (0.5% on testnet, capped at 5% by the contract). A roadmap to mainnet that follows QDay's own Phase 1.5 plan | [Roadmap](docs/ROADMAP.md) · [QDay fit](#where-renew-fits-qdays-roadmap) |
| **Safety, trust and controls** | Least privilege (the permit covers the commitment only), expiry, per-agent caps, instant revoke, cancel enforced on chain, no back-charging, a refusal you can open, and a full on-chain audit trail | [Promises](https://renew.iamalikex.tech/#promises) · [SECURITY.md](docs/SECURITY.md) |
| **Requirements** | Public repo (MIT) · contracts on Aevum testnet with verified source · live deployment · demo video · docs | this repo · [renew.iamalikex.tech](https://renew.iamalikex.tech) |

## Proof

| What | Transaction |
|---|---|
| Deploy Renew | [`0x7e98a689…`](https://explorer-test.qday.info/tx/0x7e98a68965a552c389c84fb2805264adcf6c5b1ba441f425185104be151982d3) |
| Deploy AgentAccountFactory | [`0x20a660ef…`](https://explorer-test.qday.info/tx/0x20a660ef328a1a12b07ce532563e0a0d173f5933119d18d409a0a6f1a5dc234d) |
| First gasless subscription (first period paid) | [`0xb70ba919…`](https://explorer-test.qday.info/tx/0xb70ba919c75f162cfee1f98fc17511ea33896af42710d8524ed1b0074d19dd11) |
| First automatic renewal (subscription #1 ran 20 periods, 19 of them by itself) | [`0x19fd119f…`](https://explorer-test.qday.info/tx/0x19fd119fa460b3a54663629ad0f70918239caf291ef855db8a209e5930ec7d45) |
| The six steps of subscription #4 | [above](#one-real-subscription) |
| Heartbeat subscription #5 (Quill Lite, every 30 minutes) | [`0x106ec848…`](https://explorer-test.qday.info/tx/0x106ec84873b7d1dc1ad74d1f1437b5ad32b19b9a1ff93c2cfc98fd8f4f803916) |
| Agent account created (gasless) | [`0xf2b5adaa…`](https://explorer-test.qday.info/tx/0xf2b5adaa322d684c637558697243b1f190a0e57ea133efa10ce2c90a9eeb5093) |
| Agent account funded by signature (EIP-3009) | [`0x1279c2a4…`](https://explorer-test.qday.info/tx/0x1279c2a483e295e3288a9eff258ae753d1362d06ce3010bd6983e6b3177fb86a) |
| Agent subscribed via MCP (inside its policy) | [`0x65b8093f…`](https://explorer-test.qday.info/tx/0x65b8093f4212cf965c36eabd0516a4a795f0c6b3ce8ee3190bc3eff6d2f75f9e) |
| Agent cancelled via MCP | [`0x2bd5d93b…`](https://explorer-test.qday.info/tx/0x2bd5d93be43179683ee6ff9bd44d13938ce9673585e60af2dfb6f00fa7b4a060) |

Live counts, read from the contract's events: [renew.iamalikex.tech/proof](https://renew.iamalikex.tech/proof).

**Tests:** 46 Foundry tests (unit, fuzz, and a fork of Aevum with the real tUSD8 covering `permit`, `permit(bytes)` and EIP-3009 with `bytes` signatures), 24 service unit tests, and 8 end-to-end tests on a local fork (subscribe → renew → fail → recover → cancel → refuse, webhooks, agent policy). CI runs them on every push.

### Addresses (Aevum testnet, chain 44005)

| Contract | Address |
|---|---|
| Renew (verified) | [`0xB7BC366740ebF417c677160Ca6d5B83835FC23Da`](https://explorer-test.qday.info/address/0xB7BC366740ebF417c677160Ca6d5B83835FC23Da) |
| AgentAccountFactory (verified) | [`0x2a406E24394D011EaA95421575CE0fAB091E98Fa`](https://explorer-test.qday.info/address/0x2a406E24394D011EaA95421575CE0fAB091E98Fa) |
| tUSD8 (FiatToken v2.2) | [`0x456569838f1d43009A91ebA4263147Afd7233483`](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483) |
| Demo business | [`0xa0B792832d2edc5Ba2E2Aa169f21d6F388C17236`](https://explorer-test.qday.info/address/0xa0B792832d2edc5Ba2E2Aa169f21d6F388C17236) |
| Agent account (MCP demo) | [`0xAB8Aa16aC17d3F669ee82c5292a3b7E9FB5Dcc4E`](https://explorer-test.qday.info/address/0xAB8Aa16aC17d3F669ee82c5292a3b7E9FB5Dcc4E) |

Plans: **#4** Quill Pro (0.10 / 3 min, the demo app) · **#6** Quill Lite (0.01 / 30 min, the heartbeat) · **#3** Market data feed for agents (0.05 / 5 min) · **#2** Writer Pro (20 / month) · **#5** the tour's first one-minute plan (the tour now makes its own 90-second plan).

## Code map

```
contracts/       Renew.sol · AgentAccount.sol · AgentAccountFactory.sol · tests (unit, fuzz, Aevum fork) · deploy script
services/        Renew API: relayer, indexer, billing assistant, notices, webhooks, live tour, starter balance
                 (Cloudflare Worker + D1, or Node)
web/             Next.js app: landing, /try, /pay, /me, /merchant, /agents, /proof, /demo/writer, /docs
mcp/             MCP server for AI agents
packages/aevum/  Shared chain config, ABIs, typed-data builders
examples/        Subscribe from a script · a webhook receiver that verifies signatures
docs/            Spec, design, architecture, API, security, roadmap
```

Read first: [`Renew.sol`](contracts/src/Renew.sol), [`AgentAccount.sol`](contracts/src/AgentAccount.sol), [`billing.ts`](services/src/billing.ts), [`tour.ts`](services/src/tour.ts).

## Run it locally

Requirements: Node 22+, pnpm 10. Foundry only for the contracts and the local chain.

### 1. The app in two minutes (no keys, no chain setup)

The web app talks to the live Renew API on Aevum testnet, so you only run the front end:

```bash
git clone --recursive https://github.com/Alike001/renew.git && cd renew
pnpm install
cp web/.env.example web/.env.local   # already points at the live API and chain 44005
pnpm --filter web dev                # http://localhost:3000
```

Everything works as on [renew.iamalikex.tech](https://renew.iamalikex.tech): the live tour on `/try`, Explore, checkout with your own wallet, the business dashboard and agent accounts.

### 2. The contract tests

```bash
make install                       # Solidity libraries (git submodules) and JS packages
make build && make test            # 46 tests, fuzzing included
make test-fork                     # 4 tests against the real tUSD8 on a fork of Aevum
pnpm --filter @renew/services test # API unit tests
```

### 3. The whole stack on your machine (local fork of Aevum, real tUSD8, no funds needed)

```bash
make fork                          # terminal 1: chain 440050 on :8555; prints 10 funded test accounts
make deploy-fork                   # terminal 2: addresses land in contracts/deployments/440050.json
cp services/.dev.vars.example services/.dev.vars
#   RENEW_ADDRESS, FACTORY_ADDRESS, START_BLOCK: from contracts/deployments/440050.json
#   RELAYER_PRIVATE_KEY, BILLING_PRIVATE_KEY: two of the test keys `make fork` printed (local only)
#   SESSION_SECRET: any long random string, e.g. `openssl rand -hex 32`
make deal TO=<an address you test with>     # gives it 100 tUSD8 and gas on the fork
pnpm --filter @renew/services build:node && node services/dist/node.mjs   # API on :8799, billing every 30 s
pnpm --filter @renew/services e2e  # 8 end-to-end tests against it

# Web app against the local API
cp web/.env.example web/.env.local  # then set RENEW_API_URL=http://localhost:8799 and NEXT_PUBLIC_CHAIN_ID=440050
pnpm --filter web dev
```

Add the fork to your wallet as network `http://127.0.0.1:8555`, chain ID `440050`.

### Environment variables

| Where | Variable | Purpose |
|---|---|---|
| `web` | `RENEW_API_URL` | Where `/api/*` is proxied (the Worker in production) |
| `web` | `NEXT_PUBLIC_CHAIN_ID` | `44005` (Aevum) or `440050` (local fork) |
| `web` | `NEXT_PUBLIC_WC_PROJECT_ID` | Optional WalletConnect project id |
| `services` | `CHAIN_ID`, `RPC_URL`, `APP_URL`, `ALLOWED_ORIGINS` | Network and app settings |
| `services` (secret) | `RELAYER_PRIVATE_KEY`, `BILLING_PRIVATE_KEY`, `TOUR_BANK_PRIVATE_KEY` | Testnet hot wallets: gasless relay, billing, the tour and starter balances |
| `services` (secret) | `SESSION_SECRET` | Signs business sessions |
| `services` (binding) | `AI` (Workers AI, free tier) | Rewrites notices in other languages; templates if absent |
| `services` (optional) | `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` | Use Claude for the rewrite instead |
| `services` | `TELEGRAM_BOT_NAME` (var); `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (secrets) | Telegram reminders. After deploying, `POST /telegram/setup` with header `x-renew-setup: <webhook secret>` registers the webhook and commands; the token never leaves the Worker |
| `mcp` | `RENEW_AGENT_KEY`, `RENEW_ACCOUNT`, `RENEW_API`, `RENEW_RPC` | The agent's key and account |

### Deploy

- **API:** `cd services && wrangler d1 create renew && wrangler d1 migrations apply renew --remote && wrangler secret bulk secrets.json && wrangler deploy` (cron every minute, plus a second pass 30 s later).
- **Web:** a Vercel project with root directory `web`, with `RENEW_API_URL` pointed at the Worker.
- **Contracts:** `make deploy-aevum ACCOUNT=<keystore> SENDER=<address>` then `make verify-aevum`.

## Honest limits

- **Testnet only**, with tUSD8 test tokens. The contracts are **not audited**.
- People need stablecoins first. Today that means buying USDT or USDC with naira on a local exchange and sending them to a wallet; Renew has no built-in on-ramp yet (first on the [roadmap](docs/ROADMAP.md)). On testnet, the starter balance removes this step.
- Renew is billing a business adds, so it works where the business takes it; ChatGPT or Netflix don't today. That is a choice, not a gap: paying them from outside would mean a card partner who can switch it off. Renew's first market is the businesses already losing customers on renewal day.
- The relayer, billing and tour wallets are server hot wallets on testnet. They can't take money outside a signed mandate, and anyone can call `charge()` or cancel directly, but the gasless path depends on them staying up.
- The starter balance and the tour are funded from a small tUSD8 bank (testnet faucets are limited), with per-wallet, per-IP and daily caps.
- The AI rewrite and the Telegram bot are live in production but have no automated tests yet; they were checked by hand (the heartbeat subscriber receives Pidgin notices written by Workers AI).
- Agent limits live in Renew's own contract (`AgentAccount`), as the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) advises for this challenge: account abstraction "isn't required", there is "no officially supported bundler or paymaster", and "for budgets, limits, expiry and revoke, write them into your own contract." Each agent account checks a session-key-style policy (top price, periods, number of subscriptions, approved businesses, expiry, instant revoke) on every signature. When QDay ships supported session keys, the same policy moves onto them. QDay's ERC-8004 agent registry is not open for this challenge, so an agent is identified by its account address, which is derived from its owner on chain.
- The dashboard reads an indexer that trails the chain by a few blocks. The chain is the source of truth, and every number links to it.
- No outside users yet: we ran everything so far ourselves.

## License and credits

MIT. Based on the **Aevum Starter Kit** (MIT, PQA Labs). The bounded-mandate model was inspired by Coinbase's Spend Permissions; Renew is an independent implementation for Aevum with clock-derived periods, on-chain failure records and policy-bound agent accounts. See [NOTICE](NOTICE).
