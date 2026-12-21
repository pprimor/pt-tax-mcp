#!/usr/bin/env node
// Remote MCP server (Streamable HTTP on /mcp). For hosting; the npm package's command is the stdio server.
// Snapshot: $PT_TAX_DB, else ~/.cache/pt-tax-mcp/pt-tax.db, downloaded at startup and re-checked every 6 hours.
// A snapshot more than a day old is refreshed and swapped in without a restart.
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { createHttpServer } from "../src/http.ts";
import { ensureSnapshot } from "../src/snapshot.ts";
import { openDb } from "../src/store/db.ts";
import { Store } from "../src/store/query.ts";

const DAY = 24 * 60 * 60 * 1000;
const path = process.env.PT_TAX_DB ?? join(homedir(), ".cache", "pt-tax-mcp", "pt-tax.db");
const url = process.env.PT_TAX_SNAPSHOT_URL;
const port = Number(process.env.PORT ?? 8080);

const pkgUrl = ["../package.json", "../../package.json"].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u))!;
const version: string = JSON.parse(readFileSync(pkgUrl, "utf8")).version;

await ensureSnapshot(path, url, DAY); // a failed first download throws: no snapshot, nothing to serve
let db: DatabaseSync = openDb(path, { readOnly: true });
let store = new Store(db);
let mtime = statSync(path).mtimeMs;
console.log(`pt-tax-mcp ${version}: snapshot built ${store.builtAt() ?? "?"}`);

async function refresh() {
  await ensureSnapshot(path, url, DAY);
  if (statSync(path).mtimeMs === mtime) return;
  try {
    const next = openDb(path, { readOnly: true });
    const nextStore = new Store(next);
    const built = nextStore.builtAt(); // fails here, not mid-request, if the file is unreadable
    const old = db;
    [db, store, mtime] = [next, nextStore, statSync(path).mtimeMs];
    setTimeout(() => old.close(), 60_000).unref(); // let requests already running on it finish
    console.log(`pt-tax-mcp: switched to snapshot built ${built ?? "?"}`);
  } catch (e) {
    console.error(`pt-tax-mcp: new snapshot unusable (${(e as Error).message}); keeping the old one`);
  }
}
setInterval(() => refresh().catch((e) => console.error(`pt-tax-mcp: refresh failed (${e.message})`)), DAY / 4);

const server = createHttpServer({
  store: () => store,
  version,
  perMinute: Number(process.env.RATE_PER_MINUTE ?? 120),
  clientIpHeader: process.env.CLIENT_IP_HEADER,
  trustedHops: Number(process.env.TRUSTED_HOPS ?? 1),
});
server.listen(port, () => console.log(`pt-tax-mcp: listening on :${port}/mcp`));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
