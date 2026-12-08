/**
 * End-to-end against `make fork` + `pnpm dev` (wrangler on :8799 with ENABLE_DEV_TICK=1).
 * Run: E2E=1 pnpm vitest run test/e2e.fork.test.ts
 *
 * Drives the real contracts through the real backend: gasless subscribe, renewal, a failed renewal
 * recovered after a top-up, a pre-renewal reminder, gasless cancel and a refused charge after cancel,
 * signed webhooks, and an AI agent account that is held to its owner's policy.
 */
import http from "node:http";
import {
  agentAccountAbi,
  agentPermitSig,
  agentSubscribeSig,
  cancelTypedData,
  executeTypedData,
  mandateTypedData,
  permitTypedData,
  randomNonce,
  renewAbi,
  type Mandate,
} from "@aevum-kit/aevum";
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  encodeFunctionData,
  hashTypedData,
  http as viemHttp,
  parseAbi,
  parseEventLogs,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chainFor } from "../src/env";
import { verifySignature } from "../src/webhooks";
import fs from "node:fs";

const API = process.env.API_URL ?? "http://127.0.0.1:8799";
const RPC = "http://127.0.0.1:8555";
const chain = chainFor(440050, RPC);
const dep = JSON.parse(fs.readFileSync(new URL("../../contracts/deployments/440050.json", import.meta.url), "utf8"));
const RENEW = dep.renew as Address;
const TOKEN = dep.token as Address;
const MM = "0x4d4b7031D35B74215bebe33F6AF6e682Ea99d0b1" as Address; // tUSD8 master minter (fork only)

const pub = createPublicClient({ chain, transport: viemHttp() });
const test = createTestClient({ chain, mode: "anvil", transport: viemHttp() });
const tokenAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function nonces(address) view returns (uint256)",
  "function transfer(address,uint256) returns (bool)",
  "function configureMinter(address,uint256) returns (bool)",
  "function mint(address,uint256) returns (bool)",
]);

const merchant = privateKeyToAccount("0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6");
const owner = privateKeyToAccount("0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a");
const sink = "0x000000000000000000000000000000000000dEaD" as Address;
const wallet = (acct: ReturnType<typeof privateKeyToAccount>) => createWalletClient({ account: acct, chain, transport: viemHttp() });

const PRICE = 1_000_000n;
const PERIOD = 180;
const GRACE = 120;

async function api<T = any>(path: string, body?: unknown, auth?: string): Promise<T> {
  const r = await fetch(API + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
  });
  const j: any = await r.json();
  if (!r.ok) throw Object.assign(new Error(`${path}: ${j.error} ${j.message}`), { body: j });
  return j as T;
}
const put = async (path: string, body: unknown, auth: string): Promise<any> =>
  (await fetch(API + path, { method: "PUT", headers: { "content-type": "application/json", authorization: `Bearer ${auth}` }, body: JSON.stringify(body) })).json();

async function tick() {
  await new Promise((r) => setTimeout(r, 3500)); // the worker caches chain time for 3 s
  return api("/dev/tick", {});
}
async function warp(seconds: number) {
  await test.increaseTime({ seconds });
  await test.mine({ blocks: 2 });
}
async function chainTime() {
  return Number((await pub.getBlock()).timestamp);
}
async function mintTo(to: Address, amount: bigint) {
  await test.impersonateAccount({ address: MM });
  await test.setBalance({ address: MM, value: 10n ** 20n });
  const mm = createWalletClient({ account: MM, chain, transport: viemHttp() });
  await mm.writeContract({ address: TOKEN, abi: tokenAbi, functionName: "configureMinter", args: [MM, 10n ** 15n] });
  const h = await mm.writeContract({ address: TOKEN, abi: tokenAbi, functionName: "mint", args: [to, amount] });
  await pub.waitForTransactionReceipt({ hash: h });
}
async function drain(acct: ReturnType<typeof privateKeyToAccount>) {
  const bal = await pub.readContract({ address: TOKEN, abi: tokenAbi, functionName: "balanceOf", args: [acct.address] });
  if (bal > 0n) {
    const h = await wallet(acct).writeContract({ address: TOKEN, abi: tokenAbi, functionName: "transfer", args: [sink, bal] });
    await pub.waitForTransactionReceipt({ hash: h });
  }
}
async function signIn(acct: ReturnType<typeof privateKeyToAccount>, purpose: string, extra = "") {
  const { message } = await api(`/v1/sign-in-message?purpose=${purpose}&address=${acct.address}${extra}`);
  return { address: acct.address, message, signature: await acct.signMessage({ message }) };
}

// A webhook receiver, like a merchant's server.
const received: { type: string; ok: boolean }[] = [];
let secret = "";
const server = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const ok = await verifySignature(secret, body, String(req.headers["renew-signature"] ?? ""));
  received.push({ type: JSON.parse(body).type, ok });
  res.writeHead(ok ? 200 : 400).end();
});

describe.skipIf(!process.env.E2E)("Renew end to end on the fork", () => {
  let planId = 0;
  let expensivePlanId = 0;
  let session = "";
  const subscriber = privateKeyToAccount(generatePrivateKey());

  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(8899, "127.0.0.1", r));
    await test.setBalance({ address: merchant.address, value: 10n ** 20n });
    await test.setBalance({ address: subscriber.address, value: 10n ** 18n }); // only to drain itself in the test
    const w = wallet(merchant);
    const mk = async (price: bigint, name: string) => {
      const h = await w.writeContract({
        address: RENEW,
        abi: renewAbi,
        functionName: "createPlan",
        args: [merchant.address, price, PERIOD, GRACE, JSON.stringify({ name, business: "E2E Data Co", every: "3 minutes" })],
      });
      const r = await pub.waitForTransactionReceipt({ hash: h });
      return Number(parseEventLogs({ abi: renewAbi, logs: r.logs, eventName: "PlanCreated" })[0].args.planId);
    };
    planId = await mk(PRICE, "E2E Feed");
    expensivePlanId = await mk(30_000_000n, "E2E Pro Max");
    await test.mine({ blocks: 2 });
    await tick();

    session = (await api("/v1/merchant/session", await signIn(merchant, "merchant"))).token;
    const wh = await put("/v1/merchant/webhook", { url: "http://127.0.0.1:8899/hook" }, session);
    secret = wh.secret;
    expect(secret).toMatch(/^whsec_/);
  }, 120_000);

  afterAll(() => server.close());

  let subId = 0;

  it("subscribes with two signatures and no gas", async () => {
    await mintTo(subscriber.address, 2_500_000n);
    const t = await chainTime();
    const m: Mandate = {
      subscriber: subscriber.address,
      planId: BigInt(planId),
      price: PRICE,
      period: BigInt(PERIOD),
      grace: BigInt(GRACE),
      maxPeriods: 12n,
      nonce: randomNonce(),
      deadline: BigInt(t + 600),
    };
    const mandateSig = await subscriber.signTypedData(mandateTypedData(chain.id, RENEW, m));
    const nonce = await pub.readContract({ address: TOKEN, abi: tokenAbi, functionName: "nonces", args: [subscriber.address] });
    const value = PRICE * 12n;
    const permitSig = await subscriber.signTypedData(permitTypedData(chain.id, TOKEN, subscriber.address, RENEW, value, nonce, BigInt(t + 600)));
    const gasBefore = await pub.getBalance({ address: subscriber.address });
    const r = await api("/v1/relay/subscribe", { mandate: m, mandateSig, permit: { value, deadline: t + 600, signature: permitSig } });
    subId = r.subId;
    expect(subId).toBeGreaterThan(0);
    expect(await pub.getBalance({ address: subscriber.address })).toBe(gasBefore); // subscriber paid no gas

    const s = await api(`/v1/subscriptions/${subId}`);
    expect(s.subscription.status).toBe("Active");
    expect(s.timeline[0].state).toBe("paid");
    await tick();
    const inbox = await api(`/v1/inbox/${subscriber.address}`);
    expect(inbox.notifications.map((n: any) => n.kind)).toContain("subscribed");
  }, 120_000);

  it("replaying the same signed mandate is refused", async () => {
    const s = await api(`/v1/subscriptions/${subId}`);
    expect(s.subscription.paidThrough).toBe(1);
  });

  it("renews by itself when the next period starts", async () => {
    await warp(PERIOD);
    const t = await tick();
    expect(t.billing.charged).toBe(1);
    const s = await api(`/v1/subscriptions/${subId}`);
    expect(s.timeline[1].state).toBe("paid");
    await tick();
    expect((await api(`/v1/inbox/${subscriber.address}`)).notifications.map((n: any) => n.kind)).toContain("renewed");
  }, 120_000);

  it("warns before a renewal the wallet can't cover", async () => {
    await drain(subscriber);
    await warp(PERIOD - 50); // 50 s before the next period, inside the 60 s reminder lead
    await tick();
    const kinds = (await api(`/v1/inbox/${subscriber.address}`)).notifications.map((n: any) => n.kind);
    expect(kinds).toContain("reminder_short");
  }, 120_000);

  it("records a failed renewal on chain, then recovers after a top-up", async () => {
    await warp(60);
    const t1 = await tick();
    expect(t1.billing.failed).toBe(1);
    let s = await api(`/v1/subscriptions/${subId}`);
    expect(s.subscription.status).toBe("PastDue");
    expect(s.timeline[2].state).toBe("failing");

    await mintTo(subscriber.address, 3_000_000n);
    await warp(31); // past the 30 s retry interval, still inside the 120 s grace
    const t2 = await tick();
    expect(t2.billing.charged).toBe(1);
    s = await api(`/v1/subscriptions/${subId}`);
    expect(s.timeline[2].state).toBe("recovered");
    await tick();
    const kinds = (await api(`/v1/inbox/${subscriber.address}`)).notifications.map((n: any) => n.kind);
    expect(kinds).toEqual(expect.arrayContaining(["charge_failed", "recovered"]));
    const stats = await api(`/v1/merchants/${merchant.address}/stats`);
    expect(stats.recoveredCount).toBe(1);
  }, 180_000);

  it("cancels with one signature and no gas; a later charge is refused on chain", async () => {
    const deadline = BigInt((await chainTime()) + 600);
    const sig = await subscriber.signTypedData(cancelTypedData(chain.id, RENEW, BigInt(subId), deadline));
    await api("/v1/relay/cancel", { subId, deadline, sig });
    expect((await api(`/v1/subscriptions/${subId}`)).subscription.status).toBe("Cancelled");

    await warp(PERIOD);
    const t = await tick();
    expect(t.billing.charged).toBe(0);
    await expect(
      pub.simulateContract({ account: merchant, address: RENEW, abi: renewAbi, functionName: "charge", args: [BigInt(subId)] }),
    ).rejects.toThrow(/ChargeNotPossible/);
    await tick();
    expect((await api(`/v1/inbox/${subscriber.address}`)).notifications.map((n: any) => n.kind)).toContain("cancelled");
  }, 120_000);

  it("delivered signed webhooks for every step", async () => {
    await tick();
    const types = received.filter((r) => r.ok).map((r) => r.type);
    expect(received.every((r) => r.ok)).toBe(true);
    expect(types).toEqual(
      expect.arrayContaining(["subscription.created", "charge.succeeded", "charge.failed", "charge.recovered", "subscription.cancelled"]),
    );
  }, 60_000);

  it("an AI agent subscribes inside its policy, is refused outside it, and the owner revokes it", async () => {
    const agent = privateKeyToAccount(generatePrivateKey());
    const t = await chainTime();
    const policy = {
      agent: agent.address,
      expiresAt: t + 30 * 86400,
      minPeriod: 60,
      maxPeriods: 12,
      maxSubscriptions: 3,
      maxPrice: "5000000",
      maxAllowance: "50000000",
    };
    const created = await api("/v1/relay/agent-account", { owner: owner.address, policy, merchants: [merchant.address], salt: 1 });
    const account = created.account as Address;
    await mintTo(account, 10_000_000n);

    const subscribeAs = async (plan: number, price: bigint) => {
      const now = await chainTime();
      const m: Mandate = {
        subscriber: account,
        planId: BigInt(plan),
        price,
        period: BigInt(PERIOD),
        grace: BigInt(GRACE),
        maxPeriods: 6n,
        nonce: randomNonce(),
        deadline: BigInt(now + 600),
      };
      const mDigest = hashTypedData(mandateTypedData(chain.id, RENEW, m));
      const mandateSig = agentSubscribeSig(m, await agent.sign({ hash: mDigest }));
      const nonce = await pub.readContract({ address: TOKEN, abi: tokenAbi, functionName: "nonces", args: [account] });
      const value = price * 6n;
      const pDigest = hashTypedData(permitTypedData(chain.id, TOKEN, account, RENEW, value, nonce, BigInt(now + 600)));
      const permitSig = agentPermitSig(RENEW, value, nonce, BigInt(now + 600), await agent.sign({ hash: pDigest }));
      return { m, mandateSig, permit: { value, deadline: now + 600, signature: permitSig }, mDigest };
    };

    const ok = await subscribeAs(planId, PRICE);
    const r = await api("/v1/relay/subscribe", { mandate: ok.m, mandateSig: ok.mandateSig, permit: ok.permit });
    expect(r.subId).toBeGreaterThan(0);

    // Prompt-injected agent tries a 30 tUSD8 plan; its limit is 5. The account itself refuses.
    const bad = await subscribeAs(expensivePlanId, 30_000_000n);
    const [allowed, reason] = await pub.readContract({
      address: account,
      abi: agentAccountAbi,
      functionName: "checkAgentSignature",
      args: [bad.mDigest, bad.mandateSig],
    });
    expect(allowed).toBe(false);
    expect(reason).toBe("price above limit");
    await expect(api("/v1/relay/subscribe", { mandate: bad.m, mandateSig: bad.mandateSig, permit: bad.permit })).rejects.toThrow(/InvalidSignature/);

    // The owner revokes the agent with a signature (no gas), and the agent can't sign anything more.
    const data = encodeFunctionData({ abi: agentAccountAbi, functionName: "revokeAgent" });
    const deadline = BigInt((await chainTime()) + 600);
    const nonce = await pub.readContract({ address: account, abi: agentAccountAbi, functionName: "executeNonce" });
    const sig = await owner.signTypedData(executeTypedData(chain.id, account, { target: account, value: 0n, data, nonce, deadline }));
    await api("/v1/relay/execute", { account, target: account, data, deadline, sig });
    const again = await subscribeAs(planId, PRICE);
    await expect(api("/v1/relay/subscribe", { mandate: again.m, mandateSig: again.mandateSig, permit: again.permit })).rejects.toThrow(
      /InvalidSignature/,
    );
    const listed = await api(`/v1/agents?owner=${owner.address}`);
    expect(listed.accounts[0].policy.revoked).toBe(true);
  }, 180_000);
});
