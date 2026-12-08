# Renew MCP server

Lets an AI agent (Claude, or any MCP client) pay for subscriptions in tUSD8 on QDay Aevum, through its **AgentAccount**. The agent signs with its own key. The account checks every signature against the policy its owner set (approved businesses, max price per period, max periods, max subscriptions, max approval, expiry) and refuses anything outside it. Renew's relayer pays the gas.

## Tools
| Tool | What it does |
|---|---|
| `renew_list_plans` | Plans with price, period and business |
| `renew_account` | The account's balance and the owner's policy |
| `renew_subscribe` | Subscribe to a plan (`planId`, `periods`). Refusals come back with the account's reason, e.g. `price above limit` |
| `renew_my_subscriptions` | Status, next renewal, remaining commitment |
| `renew_cancel` | Cancel a subscription (gasless) |

## Setup
1. Create an agent account at https://renew.iamalikex.tech/agents. Paste your agent's address as the agent key, then fund it (no gas).
2. Build: `pnpm --filter @renew/mcp build`
3. Add it to your MCP client, for example Claude Desktop's `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "renew": {
      "command": "node",
      "args": ["/path/to/renew/mcp/dist/index.mjs"],
      "env": {
        "RENEW_AGENT_KEY": "0x…testnet agent key…",
        "RENEW_ACCOUNT": "0x…agent account…"
      }
    }
  }
}
```

Claude Code: `claude mcp add renew -e RENEW_AGENT_KEY=0x… -e RENEW_ACCOUNT=0x… -- node /path/to/renew/mcp/dist/index.mjs`

Optional env: `RENEW_API` (default `https://renew.iamalikex.tech/api`), `RENEW_RPC` (default `https://rpc-test.qday.info`).

Testnet only: keep the agent key in a test wallet.
