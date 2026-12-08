import { describe, expect, it } from "vitest";
import { fmtRelative, fmtTime, keepsFacts, LANGS, templateNotice, type Facts, type NoticeKind } from "../src/wording";
import { formatPeriod, formatUsd8 } from "@aevum-kit/aevum";

const facts: Facts = {
  plan: "Writer Pro", business: "Demo AI writing tool", amount: "0.10 tUSD8", shortBy: "0.04 tUSD8",
  when: "8 Dec, 14:03 UTC", whenRelative: "in 1 minute", graceEnds: "8 Dec, 14:05 UTC", next: "8 Dec, 14:06 UTC", reason: "InsufficientBalance",
};
const kinds: NoticeKind[] = ["subscribed", "renewed", "charge_failed", "recovered", "reminder_short", "lapsed", "cancelled", "ended"];

describe("notice templates", () => {
  it("exist for every language and kind, and mention the plan", () => {
    for (const lang of LANGS) for (const kind of kinds) {
      const n = templateNotice(kind, lang, facts);
      expect(n.title.length).toBeGreaterThan(3);
      expect(`${n.title} ${n.body}`).toContain("Writer Pro");
    }
  });
  it("a reminder keeps the amount and the shortfall in every language", () => {
    for (const lang of LANGS) {
      const n = templateNotice("reminder_short", lang, facts);
      expect(n.body).toContain("0.10 tUSD8");
      expect(n.body).toContain("0.04 tUSD8");
    }
  });
  it("the guard rejects a rewrite that changed an amount", () => {
    expect(keepsFacts("Pay 0.10 tUSD8 for Writer Pro by 8 Dec, 14:03 UTC, short 0.04 tUSD8, 8 Dec, 14:05 UTC 8 Dec, 14:06 UTC", facts)).toBe(true);
    expect(keepsFacts("Pay 0.1 tUSD8 for Writer Pro", facts)).toBe(false);
  });
});

describe("formatting", () => {
  it("formats times and amounts", () => {
    expect(fmtTime(Date.UTC(2026, 11, 8, 14, 3) / 1000)).toBe("8 Dec, 14:03 UTC");
    expect(fmtRelative(90, "en")).toBe("in 2 minutes");
    expect(fmtRelative(3 * 86400, "fr")).toBe("dans 3 jours");
    expect(formatUsd8(100000n)).toBe("0.10");
    expect(formatUsd8(20_000_000n)).toBe("20.00");
    expect(formatUsd8(1_234_567n)).toBe("1.234567");
    expect(formatPeriod(180)).toBe("3 minutes");
    expect(formatPeriod(2592000)).toBe("month");
  });
});
