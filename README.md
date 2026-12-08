# Renew: subscriptions in stablecoins, on QDay Aevum

**Card declined? Pay with the dollars you already hold.** Renew is a *card on file* for tUSD8. You subscribe once with two signatures and pay no gas. It renews by itself and warns you before it does. You can cancel in one tap. The contract guarantees a business can **never take more, take twice, or take after you cancel**. AI agents can subscribe too, but only inside limits their owner sets.

| | |
|---|---|
| **Live app** | https://renew.iamalikex.tech (mirror: https://renew-self.vercel.app) |
| **Try it with no wallet** | https://renew.iamalikex.tech/try: a whole subscription life on Aevum in ~3 minutes |
| **Demo video** | _link added at submission_ |
| **Network** | QDay Aevum testnet (chain `44005`), tUSD8 |
| **Contracts** | [Renew](https://explorer-test.qday.info/address/0xB7BC366740ebF417c677160Ca6d5B83835FC23Da) · [AgentAccountFactory](https://explorer-test.qday.info/address/0x2a406E24394D011EaA95421575CE0fAB091E98Fa), both verified |
| **Tests** | 46 contract tests · 24 service unit tests · 8 end-to-end tests against a fork of Aevum |

---

## The problem

I tried to pay for ChatGPT Plus with my Nigerian card. It was declined, again and again. Naira cards are routinely declined by dollar merchants, or capped at $20–50 a month. ChatGPT Plus is the single most common reason Nigerians get a virtual card at all. Millions of people in countries with currency controls hold their dollars as stablecoins. But **a stablecoin can only be pushed, never charged**. There is no "card on file". You either pay by hand every month and lose access when you forget, or sign an unlimited approval and hope.

Renew is the missing piece: a **bounded, cancellable mandate** that a business can collect on, enforced by a contract on Aevum.

## What a judge can verify in 3 minutes

1. Open **[/try](https://renew.iamalikex.tech/try)** and press start. The app creates a fresh wallet and subscribes it to a one-minute plan. Watch it **renew by itself**, then **fail on chain** when the wallet runs dry. Top up and it **recovers**. Cancel, then press **"Try to charge me now"**: the chain refuses, and the refusal is a failed transaction you can open on the explorer.
2. Open **[/demo/writer](https://renew.iamalikex.tech/demo/writer)**. Quill is a real integration: Pro features unlock while a Renew subscription is paid and lock when it isn't.
3. Open **[/merchant?address=0xa0B7…7236](https://renew.iamalikex.tech/merchant?address=0xa0B792832d2edc5Ba2E2Aa169f21d6F388C17236)**. It shows the demo business's MRR, subscribers, collected revenue and **revenue recovered by retries**, plus a live activity feed.
4. Open **[/agents](https://renew.iamalikex.tech/agents)**. You create an agent account whose policy says "max 0.10 tUSD8 per period". The agent subscribes to a 0.05 data feed and gets **approved**. It tries a 20 tUSD8 plan and gets **refused: price above limit**.

## Features

**For subscribers** ([/me](https://renew.iamalikex.tech/me))
- **Gasless checkout:** two EIP-712 signatures (mandate + tUSD8 permit). The relayer pays the gas, and the first period is charged in the same transaction.
- **Consent card:** "Quill can take up to 0.10 tUSD8 once every 3 minutes for 12 periods. It can never take more, take twice in a period, or take anything after you cancel." The same card is your receipt.
- **Renewal timeline:** one cell per period (paid ✓, retrying, recovered ↺, skipped, upcoming), each linked to its transaction.
- **Money calendar:** renewals for the next 30 days against your balance, e.g. "Short by 0.20 tUSD8 for Friday's renewal".
- **Cancel** any subscription with one signature, no gas. **Revoke everything** with one zero-permit.
- **Pay now** recovers a past-due period right after a top-up.
- **Notices** in English, Nigerian Pidgin, Yoruba, Hausa and French: subscribed, renewing soon, balance short, couldn't renew, recovered, lapsed, cancelled. Optional Telegram delivery. If an Anthropic key is set, Claude rewrites the wording, and a guard keeps every amount and date exactly as in the template.

**For businesses** ([/merchant](https://renew.iamalikex.tech/merchant))
- Create plans with a live consent-card preview. Share a checkout link (`/pay/<id>?return=…`) or a one-line button (`button.js`).
- KPIs: MRR, paying subscribers, churn, collected, **recovered by retries**, and a 14-day chart.
- **Signed webhooks** (HMAC-SHA256, Stripe-style `Renew-Signature`), retried with backoff, with a delivery log and one-click retry.
- API keys, an access check (`GET /v1/access`), and a REST API over everything.

**For AI agents** ([/agents](https://renew.iamalikex.tech/agents), [`mcp/`](mcp/))
- **AgentAccount (ERC-1271):** the owner sets a policy covering approved businesses, max price per period, shortest period, max periods, max subscriptions, max approval and expiry. The account decodes everything the agent signs and checks it against that policy. `checkAgentSignature` explains every refusal.
- Created and funded **without gas**: CREATE2 factory, plus an EIP-3009 `transferWithAuthorization` funding signature. The owner revokes, re-limits or withdraws by signature.
- **MCP server:** `renew_list_plans`, `renew_account`, `renew_subscribe`, `renew_my_subscriptions` and `renew_cancel`, so Claude or any MCP client can pay for tools and data inside the owner's limits.

## How it works

```mermaid
flowchart LR
  U[Subscriber wallet] -- "2 signatures: mandate + permit" --> W[Web app<br/>Next.js on Vercel]
  AG[AI agent via MCP] -- "agent-signed mandate + permit" --> API
  W -- "/api rewrite" --> API[Renew API<br/>Cloudflare Worker + D1]
  API -- "relayer pays gas" --> R[(Renew contract<br/>Aevum testnet)]
  R -- "ERC-1271 isValidSignature" --> AA[(AgentAccount<br/>owner policy)]
  R -- "permit / transferFrom" --> T[(tUSD8)]
  CRON[Billing assistant<br/>cron every 30 s] -- "chargeMany, retries" --> R
  R -- "events" --> IDX[Indexer] --> DB[(D1)]
  DB --> N[Notices · Telegram] & WH[Signed webhooks] --> M[Business]
```

- **Periods come from the clock.** Period *k* starts at `start + k·period` and can be charged once, only inside its grace window. A missed period is skipped for good: **no back-charging**.
- **`chargeMany` never reverts the batch.** A due period that can't be paid emits `ChargeFailed(reason)`, so failures are on-chain records and one bad wallet can't block everyone else.
- **The billing assistant is a convenience, not a trust assumption.** `charge()` and `cancel()` are permissionless or signature-based. If Renew's servers vanish, anyone can keep subscriptions running, and subscribers can still cancel.
- Billing decisions use the **chain's clock**, and each charge is confirmed with an `isDue` multicall before it is sent.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/API.md](docs/API.md) · [docs/SECURITY.md](docs/SECURITY.md) · [docs/DESIGN.md](docs/DESIGN.md) · [docs/ROADMAP.md](docs/ROADMAP.md)

## On-chain proof (Aevum testnet)

| What | Transaction |
|---|---|
| Deploy Renew | [0x7e98a689…](https://explorer-test.qday.info/tx/0x7e98a68965a552c389c84fb2805264adcf6c5b1ba441f425185104be151982d3) |
| Deploy AgentAccountFactory | [0x20a660ef…](https://explorer-test.qday.info/tx/0x20a660ef328a1a12b07ce532563e0a0d173f5933119d18d409a0a6f1a5dc234d) |
| First gasless subscription (first period paid) | [0xb70ba919…](https://explorer-test.qday.info/tx/0xb70ba919c75f162cfee1f98fc17511ea33896af42710d8524ed1b0074d19dd11) |
| First automatic renewal (nobody clicked) | [0x19fd119f…](https://explorer-test.qday.info/tx/0x19fd119fa460b3a54663629ad0f70918239caf291ef855db8a209e5930ec7d45) |
| Tour: subscribe | [0x4b6260e9…](https://explorer-test.qday.info/tx/0x4b6260e9d70cfc671665644bd2faedd86cec8e550ba220ea31d0e4aaaecea108) |
| Tour: automatic renewal | [0x6eb55091…](https://explorer-test.qday.info/tx/0x6eb5509168f926ff3db73cec22d3e74c466b7dfb2c405e364b4542a400f9dd36) |
| Tour: `ChargeFailed` (balance too low) | [0x1f9e6574…](https://explorer-test.qday.info/tx/0x1f9e65740a0559c2c8257f2dc4091a6ca780fa57207f30f08b0516b33d1db0dc) |
| Tour: recovered after top-up | [0xa85a76f3…](https://explorer-test.qday.info/tx/0xa85a76f3be24e8fabe12de795422e88d67770070bdf42a84a48c1348cc24c511) |
| Tour: gasless cancel | [0x190c24a6…](https://explorer-test.qday.info/tx/0x190c24a61c95e73b7feeedee8a1ff5d32831f3470565ee0839f1f8995095df20) |
| Tour: charge after cancel, **refused** (`ChargeNotPossible`) | [0xbbf44342…](https://explorer-test.qday.info/tx/0xbbf443420b02e736f97a1409825cbe1e8158d1158ed1f784ac058ebb61852276) |
| Agent account created (gasless) | [0xf2b5adaa…](https://explorer-test.qday.info/tx/0xf2b5adaa322d684c637558697243b1f190a0e57ea133efa10ce2c90a9eeb5093) |
| Agent account funded by signature (EIP-3009) | [0x1279c2a4…](https://explorer-test.qday.info/tx/0x1279c2a483e295e3288a9eff258ae753d1362d06ce3010bd6983e6b3177fb86a) |
| Agent subscribed via MCP (inside policy) | [0x65b8093f…](https://explorer-test.qday.info/tx/0x65b8093f4212cf965c36eabd0516a4a795f0c6b3ce8ee3190bc3eff6d2f75f9e) |
| Agent cancelled via MCP | [0x2bd5d93b…](https://explorer-test.qday.info/tx/0x2bd5d93be43179683ee6ff9bd44d13938ce9673585e60af2dfb6f00fa7b4a060) |

## Addresses

| Contract | Address |
|---|---|
| Renew | `0xB7BC366740ebF417c677160Ca6d5B83835FC23Da` |
| AgentAccountFactory | `0x2a406E24394D011EaA95421575CE0fAB091E98Fa` |
| tUSD8 (FiatToken v2.2) | `0x456569838f1d43009A91ebA4263147Afd7233483` |
| Demo business | `0xa0B792832d2edc5Ba2E2Aa169f21d6F388C17236` |

Plans: #4 Quill Pro (0.10 / 3 min, the demo app), #3 Market data feed for agents (0.05 / 5 min), #2 Writer Pro monthly (20 / month), #5 the tour's one-minute plan.

## Run it yourself

Requirements: Node 22+, pnpm 10, Foundry.

```bash
pnpm install
make build && make test            # contracts: 46 tests
pnpm --filter @renew/services test # services: unit tests

# Full stack on a local fork of Aevum (real tUSD8, no funds needed)
make fork                          # terminal 1: chain 440050 on :8555
make deploy-fork                   # terminal 2
cp services/.dev.vars.example services/.dev.vars   # fill in the fork addresses + test keys
pnpm --filter @renew/services build:node && node services/dist/node.mjs   # API on :8799
pnpm --filter @renew/services e2e  # 8 end-to-end tests: subscribe → renew → fail → recover → cancel → refuse, webhooks, agent policy

# Web app
cp web/.env.example web/.env.local  # RENEW_API_URL=http://localhost:8799, NEXT_PUBLIC_CHAIN_ID=440050
pnpm --filter web dev
```

### Environment variables

| Where | Variable | Purpose |
|---|---|---|
| `web` | `RENEW_API_URL` | Where `/api/*` is proxied (the Worker in production) |
| `web` | `NEXT_PUBLIC_CHAIN_ID` | `44005` (Aevum) or `440050` (local fork) |
| `web` | `NEXT_PUBLIC_WC_PROJECT_ID` | Optional WalletConnect project id |
| `services` | `CHAIN_ID`, `RPC_URL`, `APP_URL`, `ALLOWED_ORIGINS` | Network and app settings |
| `services` (secret) | `RELAYER_PRIVATE_KEY`, `BILLING_PRIVATE_KEY`, `TOUR_BANK_PRIVATE_KEY` | Testnet hot wallets: gasless relay, billing, the /try tour |
| `services` (secret) | `SESSION_SECRET` | Signs business sessions |
| `services` (optional) | `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` | Claude rewrites notices (templates otherwise) |
| `services` (optional) | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_NAME`, `TELEGRAM_WEBHOOK_SECRET` | Telegram reminders |
| `mcp` | `RENEW_AGENT_KEY`, `RENEW_ACCOUNT`, `RENEW_API`, `RENEW_RPC` | The agent's key and account |

### Deploy

- **API:** `cd services && wrangler d1 create renew && wrangler d1 migrations apply renew --remote && wrangler secret bulk secrets.json && wrangler deploy` (cron every minute, plus a second pass 30 s later).
- **Web:** a Vercel project with root directory `web`, with `RENEW_API_URL` pointed at the Worker.
- **Contracts:** `make deploy-aevum ACCOUNT=<keystore> SENDER=<address>` then `make verify-aevum`.

## Project layout

```
contracts/   Renew.sol, AgentAccount.sol, AgentAccountFactory.sol, tests (unit + fork), deploy script
services/    Renew API: relayer, indexer, billing assistant, notices, webhooks, live tour (Cloudflare Worker + D1, or Node)
web/         Next.js app: landing, /try, /pay, /me, /merchant, /agents, /demo/writer, /docs
mcp/         MCP server for AI agents
packages/aevum/  Shared chain config, ABIs, typed-data builders
docs/        Spec, design, architecture, API, security, roadmap
```

## License and credits

MIT. Based on the **Aevum Starter Kit** (MIT, PQA Labs). The bounded-mandate model was inspired by Coinbase's Spend Permissions; Renew is an independent implementation for Aevum with clock-derived periods, on-chain failure records and policy-bound agent accounts. See [NOTICE](NOTICE).
