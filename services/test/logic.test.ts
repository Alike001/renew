import { describe, expect, it } from "vitest";
import { dueOf, nextChargeAt, remainingCommitment, retryInterval, reminderLead, statusOf, timeline, type SubRow } from "../src/logic";

const base: SubRow = {
  id: 1, plan_id: 1, merchant: "0xm", subscriber: "0xs", price: "100000",
  period: 180, grace: 120, max_periods: 3, start_at: 1000, paid_through: 1, cancelled: 0,
};
const sub = (o: Partial<SubRow> = {}) => ({ ...base, ...o });

describe("status mirrors Renew.status()", () => {
  it("is Active while the current period is paid", () => expect(statusOf(sub(), 1000 + 179)).toBe("Active"));
  it("is PastDue inside the grace window of an unpaid period", () => expect(statusOf(sub(), 1180 + 120)).toBe("PastDue"));
  it("is Lapsed once the grace window has passed", () => expect(statusOf(sub(), 1180 + 121)).toBe("Lapsed"));
  it("is Ended after the last period", () => expect(statusOf(sub(), 1000 + 3 * 180)).toBe("Ended"));
  it("is Cancelled whatever the time", () => expect(statusOf(sub({ cancelled: 1 }), 1100)).toBe("Cancelled"));
});

describe("due mirrors Renew._due()", () => {
  it("period 1 is due from its start to the end of grace", () => {
    expect(dueOf(sub(), 1179).due).toBe(false);
    expect(dueOf(sub(), 1180)).toEqual({ due: true, k: 1 });
    expect(dueOf(sub(), 1300).due).toBe(true);
    expect(dueOf(sub(), 1301).due).toBe(false);
  });
  it("never back-charges: a lapsed period stays unpaid when the next one starts", () => {
    expect(dueOf(sub(), 1360)).toEqual({ due: true, k: 2 });
  });
  it("nothing is due after cancel or after maxPeriods", () => {
    expect(dueOf(sub({ cancelled: 1 }), 1180).due).toBe(false);
    expect(dueOf(sub({ paid_through: 3 }), 1540).due).toBe(false);
  });
  it("a paid period is never due twice", () => expect(dueOf(sub({ paid_through: 2 }), 1200).due).toBe(false));
});

describe("nextChargeAt and remainingCommitment", () => {
  it("points at the next period start while paid", () => expect(nextChargeAt(sub(), 1100)).toBe(1180));
  it("points at the current period while it is still collectable", () => expect(nextChargeAt(sub(), 1250)).toBe(1180));
  it("skips a lapsed period", () => expect(nextChargeAt(sub(), 1301)).toBe(1360));
  it("is 0 when nothing more can be charged", () => {
    expect(nextChargeAt(sub({ paid_through: 3 }), 1400)).toBe(0);
    expect(nextChargeAt(sub({ cancelled: 1 }), 1100)).toBe(0);
  });
  it("remaining commitment counts only collectable periods", () => {
    expect(remainingCommitment(sub(), 1100)).toBe(200000n);
    expect(remainingCommitment(sub(), 1301)).toBe(100000n);
    expect(remainingCommitment(sub({ cancelled: 1 }), 1100)).toBe(0n);
  });
});

describe("billing cadence", () => {
  it("retries a 2-minute grace every 30 s and a 3-day grace every 6 h", () => {
    expect(retryInterval(120)).toBe(30);
    expect(retryInterval(3 * 86400)).toBe(6 * 3600);
  });
  it("reminds a minute ahead for 3-minute plans and 3 days ahead for monthly", () => {
    expect(reminderLead(180)).toBe(60);
    expect(reminderLead(30 * 86400)).toBe(3 * 86400);
  });
});

describe("timeline", () => {
  const ev = (name: "Charged" | "ChargeFailed", p: number, tx: string) => ({ name, period_index: p, tx_hash: tx, ts: 0 });
  it("shows paid, recovered, failing and future cells", () => {
    const cells = timeline(sub({ paid_through: 2, max_periods: 6 }), [ev("Charged", 0, "a"), ev("ChargeFailed", 1, "b"), ev("Charged", 1, "c"), ev("ChargeFailed", 2, "d")], 1360 + 10, 2);
    expect(cells.map((c) => c.state)).toEqual(["paid", "recovered", "failing", "future", "future"]);
    expect(cells[1].failTxs).toEqual(["b"]);
  });
  it("marks a lapsed period and a period cut short by cancel", () => {
    const lapsed = timeline(sub(), [ev("Charged", 0, "a")], 1360 + 10, 0);
    expect(lapsed.map((c) => c.state)).toEqual(["paid", "lapsed", "due"]);
    const cancelled = timeline(sub({ cancelled: 1, cancelled_at: 1200 }), [ev("Charged", 0, "a")], 1250, 3);
    expect(cancelled.map((c) => c.state)).toEqual(["paid", "skipped"]);
  });
});
