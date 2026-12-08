/**
 * Run the Renew backend on plain Node.js (22+) instead of Cloudflare Workers.
 * Same app, same SQL; D1 is replaced by Node's built-in SQLite. Useful for local development
 * and for self-hosting on any server. The billing tick runs every 30 seconds.
 *
 *   pnpm build:node && node dist/node.mjs            # reads .dev.vars (or the environment)
 *   PORT=8799 DB_PATH=.data/renew.sqlite CRON=off ...  # options
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { app } from "./api";
import type { Env } from "./env";
import { tick } from "./tick";

// ------------------------------------------------------------------------------------------------
// A small D1-compatible wrapper over node:sqlite (only what Renew uses)
// ------------------------------------------------------------------------------------------------

class Stmt {
  constructor(
    private db: DatabaseSync,
    private sql: string,
    private args: SQLInputValue[] = [],
  ) {}
  bind(...args: unknown[]) {
    return new Stmt(this.db, this.sql, args.map((a) => (a === undefined ? null : typeof a === "boolean" ? Number(a) : (a as SQLInputValue))));
  }
  async first<T>(col?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.args) as Record<string, unknown> | undefined;
    if (!row) return null;
    return (col ? row[col] : { ...row }) as T;
  }
  async all<T>() {
    const rows = this.db.prepare(this.sql).all(...this.args) as Record<string, unknown>[];
    return { results: rows.map((r) => ({ ...r })) as T[], success: true, meta: {} };
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.args);
    return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  runSync() {
    return this.db.prepare(this.sql).run(...this.args);
  }
}

class NodeD1 {
  constructor(private db: DatabaseSync) {}
  prepare(sql: string) {
    return new Stmt(this.db, sql);
  }
  async batch(stmts: Stmt[]) {
    this.db.exec("BEGIN");
    try {
      const out = stmts.map((s) => {
        const r = s.runSync();
        return { success: true, results: [], meta: { changes: Number(r.changes) } };
      });
      this.db.exec("COMMIT");
      return out;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  async exec(sql: string) {
    this.db.exec(sql);
    return { count: 0, duration: 0 };
  }
}

function migrate(db: DatabaseSync, dir: string) {
  db.exec("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (db.prepare("SELECT 1 FROM _migrations WHERE name = ?").get(f)) continue;
    db.exec("BEGIN");
    db.exec(fs.readFileSync(path.join(dir, f), "utf8"));
    db.prepare("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)").run(f, Math.floor(Date.now() / 1000));
    db.exec("COMMIT");
    console.log(`applied migration ${f}`);
  }
}

function loadVars(file: string): Record<string, string> {
  if (!fs.existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

// ------------------------------------------------------------------------------------------------

const root = process.cwd();
const vars = { ...loadVars(path.join(root, process.env.VARS_FILE ?? ".dev.vars")), ...process.env } as Record<string, string>;
const dbPath = vars.DB_PATH ?? path.join(root, ".data", "renew.sqlite");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const sqlite = new DatabaseSync(dbPath);
sqlite.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
migrate(sqlite, path.join(root, "migrations"));

const env = { ...vars, DB: new NodeD1(sqlite) } as unknown as Env;
const execCtx = { waitUntil: (p: Promise<unknown>) => void p.catch(console.error), passThroughOnException() {}, props: {} };

const server = http.createServer(async (req, res) => {
  try {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    headers.set("cf-connecting-ip", req.socket.remoteAddress ?? "local");
    const request = new Request(`http://${req.headers.host ?? "localhost"}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    });
    const response = await app.fetch(request, env, execCtx as never);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error(e);
    res.writeHead(500).end();
  }
});

const port = Number(vars.PORT ?? 8799);
server.listen(port, () => console.log(`Renew backend on http://localhost:${port} (chain ${vars.CHAIN_ID}, db ${dbPath})`));

if (vars.CRON !== "off") {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      console.log(JSON.stringify(await tick(env), (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
    } finally {
      running = false;
    }
  };
  setInterval(run, Number(vars.TICK_MS ?? 30_000));
  void run();
}
