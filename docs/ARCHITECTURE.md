# Renew: architecture

```mermaid
flowchart TB
  subgraph Clients
    W[Web app · Next.js on Vercel<br/>/try /pay /me /merchant /agents /demo/writer /docs]
    MCP[MCP server · agent key]
    BIZ[Business backend<br/>access check · webhooks]
  end
  subgraph API[Renew API · Cloudflare Worker + D1]
    REL[Relayer<br/>simulate → send → index]
    IDX[Indexer<br/>1000-block chunks]
    BILL[Billing assistant<br/>reminders · chargeMany · retries]
    REACT[Reactions<br/>notices · webhooks]
    TOUR[Live tour<br/>throwaway wallets]
  end
  subgraph Aevum[QDay Aevum testnet · 44005]
    R[Renew]
    F[AgentAccountFactory]
    AA[AgentAccount ERC-1271]
    T[tUSD8 · FiatToken v2.2]
  end
  W -- "/api rewrite" --> API
  MCP --> API
  BIZ --> API
  REL --> R & F & T
  BILL --> R
  R -- isValidSignature --> AA
  R -- permit / transferFrom --> T
  F -- CREATE2 --> AA
  R -. events .-> IDX --> REACT
  REACT -- HMAC webhooks --> BIZ
  REACT -- Telegram --> TG[Subscriber]
```

## Contracts
- **`Renew.sol`**: plans (`createPlan`, `setPlanActive`), subscriptions (`subscribe` with mandate + permit, first period charged atomically), `charge` / `chargeMany` (permissionless), `cancel` / `cancelBySig`, `endByMerchant`. Views for the UI and the billing bot: `status`, `isDue`, `nextChargeAt`, `remainingCommitment`. Fee in bps, capped at 5% (0.5% on testnet).
- **`AgentAccount.sol`**: an ERC-1271 wallet with an owner and an agent. Agent signatures are `abi.encode(kind, payload, ecdsaSig)`. kind 1 is a subscribe mandate, 2 a tUSD8 permit, 3 a cancel. The account re-hashes the payload, checks it matches the hash Renew asks about, then checks the policy. The owner acts directly or by `executeBySig` (gasless).
- **`AgentAccountFactory.sol`**: CREATE2, with a salt that commits to owner, policy and approved businesses, so the address can be funded before deployment.

## Workflows

### Subscribe (gasless)
1. The app reads the plan, and the subscriber picks a commitment of N periods.
2. Wallet signature 1: EIP-712 `Subscribe(subscriber, planId, price, period, grace, maxPeriods, nonce, deadline)`.
3. Wallet signature 2: tUSD8 `Permit(owner, Renew, allowance + price·N, nonce, deadline)`.
4. `POST /v1/relay/subscribe`. The relayer simulates, sends, waits for the receipt and indexes it. The first period is paid in that same transaction.

### Renewal
Every 30 seconds (cron each minute plus a second pass 30 s later) the Worker runs four steps:
1. **index**: decode `Renew` and factory logs in 1000-block chunks, one confirmation.
2. **billing**: find periods due by the chain's clock. For each one, wait for the retry backoff (`clamp(grace/4, 30 s, 6 h)`), confirm with an `isDue` multicall, then charge in batches of 40 with `chargeMany`. It also sends "renewing soon" and "balance short" reminders (`clamp(period/3, 60 s, 3 days)` ahead) and marks lapsed periods.
3. **react**: turn new events into notices (5 languages; optional Claude rewrite with a facts guard) and webhook deliveries.
4. **webhooks**: deliver with HMAC signatures, backing off after 30 s, 2 min, 10 min, 1 h, 6 h and 24 h.

### Failure and recovery
A due period that can't be paid emits `ChargeFailed(reason)`. The subscriber is told how much they're short and when the grace window ends, and access stays on (`PastDue`). After a top-up, "Pay now" (`POST /v1/relay/charge`) or the next retry collects it, and the period is shown as **recovered**. If the grace window passes first, the period is skipped for good.

### Agent subscribe
The agent signs the mandate digest and the permit digest with its key, wrapped as kind 1 and kind 2 payloads. Renew calls `isValidSignature` on the account, which checks the policy. Before sending, clients call `checkAgentSignature` to get a human-readable refusal reason.

### Live tour (`/try`)
`POST /v1/tour` creates a throwaway wallet. The tour bank sends it exactly two payments, and it subscribes to a one-minute plan whose payout is the bank. While the page polls, due periods are attempted to the second. "Charge anyway" sends a real `charge()` with a fixed gas limit, so the refusal is mined as a reverted transaction (`ChargeNotPossible(NotDue)`).

## Data (D1 / SQLite)
`plans`, `subscriptions`, `events` (every decoded log, keyed by block and log index), `attempts`, `notifications` (unique per address/sub/period/kind), `profiles` (language, Telegram), `merchants` (hashed API key, webhook), `deliveries`, `agent_accounts`, `tours`, `relays`, `rate_limits`, `cursor`.

The same Hono app runs on Cloudflare Workers (D1) and on Node (`services/src/node.ts`, a D1 shim over `node:sqlite`) for local development and tests.
