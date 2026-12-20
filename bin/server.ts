#!/usr/bin/env node
// stdio MCP server. Snapshot: --db, else $PT_TAX_DB, else ~/.cache/pt-tax-mcp/pt-tax.db.
// Only the default location is managed: downloaded on first run, refreshed weekly from the latest release.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "../src/server.ts";
import { ensureSnapshot } from "../src/snapshot.ts";
import { openDb } from "../src/store/db.ts";
import { Store } from "../src/store/query.ts";

const { values } = parseArgs({ options: { db: { type: "string" } } });
const explicit = values.db ?? process.env.PT_TAX_DB;
const db = explicit ?? join(homedir(), ".cache", "pt-tax-mcp", "pt-tax.db");
if (!explicit) {
  try {
    await ensureSnapshot(db, process.env.PT_TAX_SNAPSHOT_URL);
  } catch (e) {
    console.error(`pt-tax-mcp: could not download the snapshot (${(e as Error).message}).`);
  }
}
if (!existsSync(db)) {
  console.error(`pt-tax-mcp: no snapshot at ${db}. Build one with \`npm run ingest -- --db ${db}\`.`);
  process.exit(1);
}
// bin/ when run from source, dist/bin/ when built: take the first package.json up the tree.
const pkgUrl = ["../package.json", "../../package.json"].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u))!;
const pkg = JSON.parse(readFileSync(pkgUrl, "utf8"));
const server = createServer(new Store(openDb(db, { readOnly: true })), pkg.version);
await server.connect(new StdioServerTransport());
