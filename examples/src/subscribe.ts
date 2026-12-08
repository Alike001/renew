/**
 * Subscribe a wallet to a Renew plan from a script: two signatures, no gas.
 *   SUBSCRIBER_PRIVATE_KEY=0x… pnpm --filter examples subscribe -- <planId> [periods]
 * The wallet needs tUSD8 for the first period (https://faucet.qday.info). Test keys only.
 */
import { mandateTypedData, permitTypedData, randomNonce, type Mandate } from "@aevum-kit/aevum";
import { createPublicClient, http, parseAbi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const API = process.env.RENEW_API ?? "https://renew.iamalikex.tech/api";
const key = process.env.SUBSCRIBER_PRIVATE_KEY as Hex | undefined;
if (!key) throw new Error("Set SUBSCRIBER_PRIVATE_KEY (a test wallet).");
const planId = Number(process.argv[2] ?? 4);
const periods = BigInt(process.argv[3] ?? 6);

const me = privateKeyToAccount(key);
const cfg = (await (await fetch(`${API}/v1/config`)).json()) as { chainId: number; renew: Address; token: Address };
const { plan } = (await (await fetch(`${API}/v1/plans/${planId}`)).json()) as { plan: { price: string; period: number; grace: number } };
const client = createPublicClient({ transport: http(process.env.RPC_URL ?? "https://rpc-test.qday.info") });
const token = parseAbi(["function nonces(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)"]);

const deadline = (await client.getBlock()).timestamp + 900n;
const m: Mandate = {
  subscriber: me.address,
  planId: BigInt(planId),
  price: BigInt(plan.price),
  period: BigInt(plan.period),
  grace: BigInt(plan.grace),
  maxPeriods: periods,
  nonce: randomNonce(),
  deadline,
};
const mandateSig = await me.signTypedData(mandateTypedData(cfg.chainId, cfg.renew, m));
const [nonce, current] = await Promise.all([
  client.readContract({ address: cfg.token, abi: token, functionName: "nonces", args: [me.address] }),
  client.readContract({ address: cfg.token, abi: token, functionName: "allowance", args: [me.address, cfg.renew] }),
]);
const value = current + m.price * periods; // add this plan's commitment to any existing approval
const signature = await me.signTypedData(permitTypedData(cfg.chainId, cfg.token, me.address, cfg.renew, value, nonce, deadline));

const res = await fetch(`${API}/v1/relay/subscribe`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ mandate: m, mandateSig, permit: { value, deadline, signature } }, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
});
console.log(res.status, await res.json());
