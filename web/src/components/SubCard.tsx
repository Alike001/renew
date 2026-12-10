"use client";

import type { Subscription, TimelineCell } from "@/lib/api";
import { clock, usd } from "@/lib/format";
import { RenewCard, type RenewCardProps } from "./RenewCard";
import { shownStatus } from "./ui";

const STAMP: Record<Subscription["status"], RenewCardProps["stamp"]> = {
  Active: null,
  PastDue: { text: "Past due", tone: "warn", sub: "access stays on" },
  Lapsed: { text: "Skipped", tone: "slate", sub: "never charged later" },
  Cancelled: { text: "Closed", tone: "slate", sub: "nothing more can be taken" },
  Ended: { text: "Done", tone: "slate", sub: "all periods used" },
};

/** A live Renew card for one subscription: pips from its timeline, a stamp from its status. */
export function SubCard({ sub, cells, now, stamp, variant }: { sub: Subscription; cells?: TimelineCell[]; now: number; stamp?: RenewCardProps["stamp"]; variant?: RenewCardProps["variant"] }) {
  const paid = cells?.filter((c) => c.state === "paid" || c.state === "recovered").length ?? 0;
  const closed = sub.status === "Cancelled" || sub.status === "Ended";
  const left = sub.nextChargeAt && !closed ? Math.max(0, sub.nextChargeAt - now) : null;
  return (
    <RenewCard
      variant={variant}
      issuer={sub.plan?.business ?? "Business"}
      number={`Sub #${sub.id}`}
      title={sub.plan?.name ?? `Plan #${sub.planId}`}
      amount={usd(sub.price)}
      every={`every ${sub.periodText} · up to ${sub.maxPeriods}`}
      pips={cells?.map((c) => c.state) ?? undefined}
      stamp={stamp !== undefined ? stamp : shownStatus(sub.status, cells) === "Renewing" ? null : STAMP[sub.status]}
      closed={closed}
      footLeft={left != null ? (left === 0 ? (shownStatus(sub.status, cells) === "PastDue" ? "Failed, retrying…" : "Renewing now…") : `Next in ${clock(left)}`) : closed ? "Closed" : "No more renewals"}
      footRight={`${paid} of ${sub.maxPeriods} paid`}
    />
  );
}
