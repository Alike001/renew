# Renew API

Base URL: `https://renew.iamalikex.tech/api` (the web app proxies `/api/*` to the Cloudflare Worker). Amounts are tUSD8 base units (6 decimals) as strings, and times are unix seconds by the chain's clock.

## Read (public: it all mirrors public chain data)
| Method | Path | Returns |
|---|---|---|
| GET | `/health` | Head block, indexer lag, gas left on the relayer and billing wallets |
| GET | `/v1/config` | Chain id, contract addresses, demo plan ids, explorer, languages |
| GET | `/v1/plans?merchant=` | `{ plans: Plan[] }`, with open-subscription counts |
| GET | `/v1/plans/:id` | `{ plan }` |
| GET | `/v1/subscriptions?subscriber=\|merchant=\|plan=` | `{ subscriptions }` with live `status` (`Active`, `PastDue`, `Lapsed`, `Cancelled`, `Ended`), `nextChargeAt`, `remainingCommitment` |
| GET | `/v1/subscriptions/:id` | `{ subscription, timeline, events, serverTime }`. The timeline has one cell per period: `paid`, `recovered`, `failing`, `due`, `lapsed`, `skipped`, `future` |
| GET | `/v1/access?subscriber=&plan=` | `{ access, status, subscriptionId, paidUntil }`. `access` is true while `Active` or `PastDue` (in grace) |
| GET | `/v1/activity?merchant=\|subscriber=&limit=` | Decoded events, newest first |
| GET | `/v1/stats` | Totals for the landing page |
| GET | `/v1/merchants/:address/stats` | MRR, subscriber counts by status, collected, fees, recovered, 14-day series |
| GET | `/v1/agents?owner=\|account=` | Agent accounts with balance and live policy |
| GET | `/v1/inbox/:address` | Notices and profile (language, Telegram linked) |

## Gasless actions (signatures in, transaction hash out)
| Method | Path | Body |
|---|---|---|
| POST | `/v1/relay/subscribe` | `{ mandate, mandateSig, permit: { value, deadline, signature } \| null }` → `{ txHash, subId }` |
| POST | `/v1/relay/cancel` | `{ subId, deadline, sig }` (EIP-712 `Cancel`, ERC-1271 accepted) |
| POST | `/v1/relay/permit` | `{ owner, value, deadline, signature }`. Spender is always Renew; `value: 0` revokes everything |
| POST | `/v1/relay/charge` | `{ subId }`. "Pay now": collects a due period |
| POST | `/v1/relay/agent-account` | `{ owner, policy, merchants, salt }` → `{ account, txHash }` |
| POST | `/v1/relay/fund-agent` | An EIP-3009 `transferWithAuthorization` to a factory-made account |
| POST | `/v1/relay/execute` | `{ account, target, data, deadline, sig }`: an owner action by signature |

Errors are `{ error, message }`, where `message` is plain language, for example `{"error":"AgentRefused","message":"The agent account refused: price above limit."}`.

## Business (auth: `Authorization: Bearer <session or rk_live_ key>`)
1. `GET /v1/sign-in-message?purpose=merchant&address=…`, then sign it with the wallet (EOA or ERC-1271).
2. `POST /v1/merchant/session { address, message, signature }` → `{ token }` (12 h).

| Method | Path | |
|---|---|---|
| GET | `/v1/merchant/me` | Key hint, webhook URL |
| POST | `/v1/merchant/api-key` | Creates `rk_live_…`, shown once; replaces the old key |
| PUT | `/v1/merchant/webhook[?rotate=1]` | `{ url }` (https) → `{ secret }` on create or rotate |
| DELETE | `/v1/merchant/webhook` | Stop deliveries |
| POST | `/v1/merchant/webhook/test` | Sends a signed test event |
| GET | `/v1/merchant/deliveries` | Delivery log |
| POST | `/v1/merchant/deliveries/:id/retry` | Retry now |

## Webhooks
Types: `subscription.created`, `charge.succeeded`, `charge.recovered`, `charge.failed`, `subscription.lapsed`, `subscription.cancelled`, `subscription.ended`, `plan.created`, `plan.updated`.

```json
{
  "id": "evt_charged_…", "type": "charge.succeeded", "created": 1765300000, "chainId": 44005,
  "data": {
    "subscription": { "subscriptionId": 7, "planId": 4, "subscriber": "0x…", "price": "100000",
                      "period": 180, "grace": 120, "maxPeriods": 12, "startAt": 1765290000 },
    "periodIndex": 3, "amount": "100000", "fee": "500",
    "chain": { "txHash": "0x…", "block": 5229183, "timestamp": 1765300000 }
  }
}
```

Header: `Renew-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, t + "." + rawBody)>`. Reject anything older than 300 s. Retries back off after 30 s, 2 min, 10 min, 1 h, 6 h and 24 h. The event `id` is stable, so deduplicate on it.

## Button
```html
<script src="https://renew.iamalikex.tech/button.js" data-plan="4" data-return="https://your.site/thanks" async></script>
```

## MCP
See [`mcp/README.md`](../mcp/README.md): `renew_list_plans`, `renew_account`, `renew_subscribe`, `renew_my_subscriptions`, `renew_cancel`.
