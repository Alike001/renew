import { agentAccountFactoryAbi, CHARGE_RESULT, MAX_LOG_RANGE, renewAbi } from "@aevum-kit/aevum";
import { getAddress, parseEventLogs, type Log } from "viem";
import { lower, type Ctx } from "./env";

/** Blocks scanned per cron tick at most (Aevum makes ~1 block/s, so this catches up fast). */
const MAX_CHUNKS_PER_TICK = 20;

/** Keep the indexer this many blocks behind head, in case of a shallow reorg. */
const CONFIRMATIONS = 3n;

/**
 * Aevum's RPC is several nodes behind one URL. The node asked for the head can be a few blocks ahead
 * of the node asked for the logs, which then returns nothing for blocks it hasn't seen, and those
 * events were skipped for good (a plan pause went missing this way). Every pass re-reads this many
 * blocks before the cursor; storing an event twice is a no-op.
 */
const OVERLAP = 30n;

export async function lastIndexedBlock(ctx: Ctx): Promise<number> {
  const row = await ctx.env.DB.prepare("SELECT last_block FROM cursor WHERE id = 1").first<{ last_block: number }>();
  return row ? row.last_block : ctx.dep.startBlock - 1;
}

/** Pull new Renew + factory events from the chain into D1. Returns how many blocks were scanned. */
export async function syncChain(ctx: Ctx): Promise<{ from: number; to: number; events: number }> {
  const head = (await ctx.client.getBlockNumber()) - CONFIRMATIONS;
  const last = BigInt(await lastIndexedBlock(ctx));
  let from = last + 1n - OVERLAP > BigInt(ctx.dep.startBlock) ? last + 1n - OVERLAP : last + 1n;
  const start = from;
  let count = 0;
  for (let i = 0; i < MAX_CHUNKS_PER_TICK && from <= head; i++) {
    const to = from + MAX_LOG_RANGE - 1n > head ? head : from + MAX_LOG_RANGE - 1n;
    const logs = await ctx.client.getLogs({
      address: [ctx.dep.renew, ctx.dep.agentAccountFactory],
      fromBlock: from,
      toBlock: to,
    });
    count += await ingestLogs(ctx, logs);
    await ctx.env.DB.prepare(
      "INSERT INTO cursor (id, last_block) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET last_block = excluded.last_block",
    )
      .bind(Number(to))
      .run();
    from = to + 1n;
  }
  return { from: Number(start), to: Number(from - 1n), events: count };
}

const blockTimes = new Map<bigint, number>();

async function blockTime(ctx: Ctx, n: bigint): Promise<number> {
  let t = blockTimes.get(n);
  if (t === undefined) {
    // A lagging RPC node may not have this block yet: ask again before giving up.
    for (let i = 0; ; i++) {
      try {
        t = Number((await ctx.client.getBlock({ blockNumber: n })).timestamp);
        break;
      } catch (e) {
        if (i >= 4) throw e;
        await new Promise((res) => setTimeout(res, 1500));
      }
    }
    blockTimes.set(n, t);
    if (blockTimes.size > 5000) blockTimes.clear();
  }
  return t;
}

/**
 * Decode and store logs (from getLogs or a transaction receipt). Idempotent: events are keyed by
 * (block, logIndex), and row updates are written so replaying a log changes nothing.
 */
export async function ingestLogs(ctx: Ctx, logs: Log[]): Promise<number> {
  const mine = logs.filter((l) => {
    const a = lower(l.address);
    return a === lower(ctx.dep.renew) || a === lower(ctx.dep.agentAccountFactory);
  });
  if (mine.length === 0) return 0;
  const renewEvents = parseEventLogs({ abi: renewAbi, logs: mine.filter((l) => lower(l.address) === lower(ctx.dep.renew)) });
  const factoryEvents = parseEventLogs({
    abi: agentAccountFactoryAbi,
    logs: mine.filter((l) => lower(l.address) === lower(ctx.dep.agentAccountFactory)),
  });
  const db = ctx.env.DB;
  let n = 0;

  for (const ev of factoryEvents) {
    if (ev.eventName !== "AccountCreated") continue;
    const ts = await blockTime(ctx, ev.blockNumber);
    await db
      .prepare("INSERT OR IGNORE INTO agent_accounts (account, owner, agent, created_at, tx_hash) VALUES (?, ?, ?, ?, ?)")
      .bind(lower(ev.args.account), lower(ev.args.owner), lower(ev.args.agent), ts, ev.transactionHash)
      .run();
  }

  for (const ev of renewEvents) {
    const ts = await blockTime(ctx, ev.blockNumber);
    const base = {
      block: Number(ev.blockNumber),
      log_index: ev.logIndex,
      tx_hash: ev.transactionHash,
      ts,
      name: ev.eventName,
      sub_id: null as number | null,
      plan_id: null as number | null,
      period_index: null as number | null,
      subscriber: null as string | null,
      merchant: null as string | null,
      amount: null as string | null,
      fee: null as string | null,
      reason: null as string | null,
    };
    const stmts: D1PreparedStatement[] = [];

    switch (ev.eventName) {
      case "PlanCreated": {
        const a = ev.args;
        base.plan_id = Number(a.planId);
        base.merchant = lower(a.merchant);
        base.amount = a.price.toString();
        stmts.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO plans (id, merchant, payout, price, period, grace, metadata, active, created_at, tx_hash)
               VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
            )
            .bind(
              Number(a.planId),
              lower(a.merchant),
              lower(a.payout),
              a.price.toString(),
              Number(a.period),
              Number(a.grace),
              a.metadata,
              ts,
              ev.transactionHash,
            ),
        );
        break;
      }
      case "PlanActiveSet": {
        base.plan_id = Number(ev.args.planId);
        base.merchant = await merchantOfPlan(ctx, base.plan_id);
        stmts.push(db.prepare("UPDATE plans SET active = ? WHERE id = ?").bind(ev.args.active ? 1 : 0, base.plan_id));
        break;
      }
      case "Subscribed": {
        const a = ev.args;
        base.sub_id = Number(a.subId);
        base.plan_id = Number(a.planId);
        base.subscriber = lower(a.subscriber);
        base.merchant = await merchantOfPlan(ctx, base.plan_id);
        base.amount = a.price.toString();
        stmts.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO subscriptions
               (id, plan_id, merchant, subscriber, price, period, grace, max_periods, start_at, paid_through, cancelled, tx_hash)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
            )
            .bind(
              base.sub_id,
              base.plan_id,
              base.merchant ?? "",
              base.subscriber,
              a.price.toString(),
              Number(a.period),
              Number(a.grace),
              Number(a.maxPeriods),
              Number(a.startAt),
              ev.transactionHash,
            ),
        );
        break;
      }
      case "Charged": {
        const a = ev.args;
        base.sub_id = Number(a.subId);
        base.period_index = Number(a.periodIndex);
        base.subscriber = lower(a.subscriber);
        base.merchant = await merchantOfSub(ctx, base.sub_id);
        base.amount = a.amount.toString();
        base.fee = a.fee.toString();
        stmts.push(
          db
            .prepare("UPDATE subscriptions SET paid_through = MAX(paid_through, ?) WHERE id = ?")
            .bind(base.period_index + 1, base.sub_id),
        );
        break;
      }
      case "ChargeFailed": {
        const a = ev.args;
        base.sub_id = Number(a.subId);
        base.period_index = Number(a.periodIndex);
        base.subscriber = lower(a.subscriber);
        base.merchant = await merchantOfSub(ctx, base.sub_id);
        base.reason = CHARGE_RESULT[Number(a.reason)] ?? String(a.reason);
        break;
      }
      case "Cancelled": {
        base.sub_id = Number(ev.args.subId);
        base.subscriber = lower(ev.args.by);
        base.merchant = await merchantOfSub(ctx, base.sub_id);
        stmts.push(
          db
            .prepare("UPDATE subscriptions SET cancelled = 1, cancelled_at = COALESCE(cancelled_at, ?), cancelled_by = ? WHERE id = ?")
            .bind(ts, lower(ev.args.by), base.sub_id),
        );
        break;
      }
      case "EndedByMerchant": {
        base.sub_id = Number(ev.args.subId);
        base.merchant = await merchantOfSub(ctx, base.sub_id);
        stmts.push(db
            .prepare("UPDATE subscriptions SET ended_by_merchant = 1, cancelled = 1, cancelled_at = COALESCE(cancelled_at, ?) WHERE id = ?")
            .bind(ts, base.sub_id));
        break;
      }
      default:
        continue;
    }

    const data = JSON.stringify(ev.args, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    stmts.unshift(
      db
        .prepare(
          `INSERT OR IGNORE INTO events
           (block, log_index, tx_hash, ts, name, sub_id, plan_id, period_index, subscriber, merchant, amount, fee, reason, data)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          base.block,
          base.log_index,
          base.tx_hash,
          base.ts,
          base.name,
          base.sub_id,
          base.plan_id,
          base.period_index,
          base.subscriber,
          base.merchant,
          base.amount,
          base.fee,
          base.reason,
          data,
        ),
    );
    await db.batch(stmts);
    n++;
  }
  return n;
}

async function merchantOfPlan(ctx: Ctx, planId: number): Promise<string | null> {
  const row = await ctx.env.DB.prepare("SELECT merchant FROM plans WHERE id = ?").bind(planId).first<{ merchant: string }>();
  if (row) return row.merchant;
  const p = await ctx.client.readContract({ address: ctx.dep.renew, abi: renewAbi, functionName: "plan", args: [BigInt(planId)] });
  return p.merchant === "0x0000000000000000000000000000000000000000" ? null : lower(getAddress(p.merchant));
}

async function merchantOfSub(ctx: Ctx, subId: number): Promise<string | null> {
  const row = await ctx.env.DB.prepare("SELECT merchant FROM subscriptions WHERE id = ?").bind(subId).first<{ merchant: string }>();
  if (row?.merchant) return row.merchant;
  const s = await ctx.client.readContract({ address: ctx.dep.renew, abi: renewAbi, functionName: "subscription", args: [BigInt(subId)] });
  return merchantOfPlan(ctx, Number(s.planId));
}
