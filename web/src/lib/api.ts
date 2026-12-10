"use client";

import { useQuery } from "@tanstack/react-query";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

/** Calls the Renew API through the same-origin /api rewrite. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: {
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
    },
    body: init.body !== undefined ? json(init.body) : undefined,
    cache: "no-store",
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const d = (data ?? {}) as { error?: string; message?: string };
    throw new ApiError(res.status, d.error ?? "Error", d.message ?? (res.status >= 500 ? "Renew's server is having a moment. Try again." : `Request failed (${res.status}).`));
  }
  return data as T;
}

export function useApi<T>(path: string | null, opts: { refetchMs?: number; token?: string } = {}) {
  return useQuery<T, ApiError>({
    queryKey: [path, opts.token ?? null],
    queryFn: () => api<T>(path!, { token: opts.token }),
    enabled: !!path,
    refetchInterval: opts.refetchMs,
    retry: (n, e) => n < 2 && (e.status ?? 500) >= 500,
  });
}

// ---------- shapes returned by the API ----------

export type Status = "Active" | "PastDue" | "Lapsed" | "Cancelled" | "Ended";

export interface Config {
  chainId: number;
  renew: `0x${string}`;
  token: `0x${string}`;
  agentAccountFactory: `0x${string}`;
  demo: { merchant: `0x${string}`; livePlan: number; monthlyPlan: number; agentPlan: number };
  explorer: string | null;
  languages: { code: string; name: string }[];
  telegramBot: string | null;
}

export interface Plan {
  id: number;
  merchant: string;
  payout: string;
  price: string;
  period: number;
  periodText: string;
  grace: number;
  graceText: string;
  active: boolean;
  metadata: { name?: string; business?: string; every?: string; description?: string };
  createdAt: number;
  txHash: string;
  openSubscriptions?: number;
}

export interface Subscription {
  id: number;
  planId: number;
  plan: { name: string; business: string | null } | null;
  merchant: string;
  subscriber: string;
  price: string;
  period: number;
  periodText: string;
  grace: number;
  maxPeriods: number;
  startAt: number;
  paidThrough: number;
  paidCount?: number | null;
  status: Status;
  endedByMerchant: boolean;
  cancelledAt: number | null;
  nextChargeAt: number | null;
  remainingCommitment: string;
  txHash: string;
}

export type CellState = "paid" | "recovered" | "failing" | "due" | "lapsed" | "future" | "skipped";
export interface TimelineCell {
  period: number;
  startsAt: number;
  graceEndsAt: number;
  state: CellState;
  failures: number;
  paidTx?: string;
  paidAt?: number;
  failTxs: string[];
  lastReason?: string;
}

export interface SubEvent {
  name: string;
  period_index: number | null;
  tx_hash: string;
  ts: number;
  amount: string | null;
  fee: string | null;
  reason: string | null;
  block: number;
}

export interface SubDetail {
  subscription: Subscription;
  timeline: TimelineCell[];
  events: SubEvent[];
  serverTime: number;
}

export interface Notice {
  id: number;
  sub_id: number;
  period_index: number | null;
  kind: string;
  lang: string;
  title: string;
  body: string;
  written_by: string;
  tx_hash: string | null;
  created_at: number;
  read_at: number | null;
}

export interface ActivityEvent {
  block: number;
  log_index: number;
  tx_hash: string;
  ts: number;
  name: string;
  sub_id: number | null;
  plan_id: number | null;
  period_index: number | null;
  subscriber: string | null;
  merchant: string | null;
  amount: string | null;
  fee: string | null;
  reason: string | null;
}

export function useConfig() {
  return useQuery<Config, ApiError>({ queryKey: ["config"], queryFn: () => api<Config>("/v1/config"), staleTime: Infinity });
}
