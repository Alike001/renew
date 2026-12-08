// Subscribes the demo wallet to a plan on Aevum through the Renew relayer (no gas needed).
// Usage: node dist/demo-subscribe.mjs [planId] [maxPeriods]   (API_URL defaults to http://localhost:8798)
import fs from "node:fs";
import { mandateTypedData, permitTypedData, randomNonce, type Mandate } from "@aevum-kit/aevum";
import { createPublicClient, http, parseAbi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const env = Object.fromEntries(
  fs.readFileSync(".env", "utf8").split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);
const API = process.env.API_URL ?? "http://localhost:8798";
const planId = BigInt(process.argv[2] ?? "1");
const maxPeriods = BigInt(process.argv[3] ?? "20");

const cfg = await (await fetch(`${API}/v1/config`)).json();
const plan = await (await fetch(`${API}/v1/plans/${planId}`)).json();
const chainId = Number(cfg.chainId);
const rpc = process.env.RPC_URL ?? "https://rpc-test.qday.info";
const pub = createPublicClient({ transport: http(rpc) });
const me = privateKeyToAccount(env.DEMO_SUBSCRIBER_PRIVATE_KEY as Hex);
const token = cfg.token as Hex;
const renew = cfg.renew as Hex;

const now = Number((await pub.getBlock()).timestamp);
const p = plan.plan ?? plan;
const m: Mandate = {
  subscriber: me.address,
  planId,
  price: BigInt(p.price),
  period: BigInt(p.period),
  grace: BigInt(p.grace),
  maxPeriods,
  nonce: randomNonce(),
  deadline: BigInt(now + 900),
};
const mandateSig = await me.signTypedData(mandateTypedData(chainId, renew, m));
const nonce = await pub.readContract({ address: token, abi: parseAbi(["function nonces(address) view returns (uint256)"]), functionName: "nonces", args: [me.address] });
const value = m.price * maxPeriods;
const signature = await me.signTypedData(permitTypedData(chainId, token, me.address, renew, value, nonce, BigInt(now + 900)));
const res = await fetch(`${API}/v1/relay/subscribe`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ mandate: m, mandateSig, permit: { value: value.toString(), deadline: String(now + 900), signature } }, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
});
console.log(res.status, JSON.stringify(await res.json(), null, 2));
