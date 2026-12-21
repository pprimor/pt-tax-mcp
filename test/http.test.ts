import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { articlesOf } from "../src/dre/parse.ts";
import { createHttpServer } from "../src/http.ts";
import { openDb, writeCode } from "../src/store/db.ts";
import { Store } from "../src/store/query.ts";

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
const logs: string[] = [];
let server: Server;
let base = "";

before(async () => {
  const db = openDb(":memory:");
  writeCode(db, "CIRS", articlesOf(JSON.parse(fixture("cirs-current.json")), "Diploma > Anexo"),
    { name: "Código do IRS", legisId: "66022085", url: "https://dre/cirs", eli: "", consolidatedOn: "2026-06-03" });
  const store = new Store(db);
  server = createHttpServer({ store: () => store, version: "9.9.9", perMinute: 20, maxBodyBytes: 4096, log: (l) => logs.push(l) });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function connect() {
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
  return client;
}

test("serves the tools over Streamable HTTP", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  assert.ok(tools.some((t) => t.name === "get_article"));
  const r: any = await client.callTool({ name: "get_article", arguments: { code: "CIRS", article: "68" } });
  assert.equal(r.isError, undefined);
  assert.match(r.content[0].text, /Artigo 68\.º/);
  await client.close();
});

test("logs the tool and code, never the query text", async () => {
  const client = await connect();
  await client.callTool({ name: "search", arguments: { query: "segredo do cliente", code: "CIRS" } });
  await client.close();
  const line = logs.find((l) => l.includes("search"));
  assert.ok(line, logs.join("\n"));
  assert.match(line, /CIRS/);
  assert.ok(!logs.some((l) => l.includes("segredo")), "query text leaked into logs");
});

test("health reports version and snapshot date", async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.version, "9.9.9");
  assert.ok("snapshot" in body);
});

test("rejects other methods, paths and oversized bodies", async () => {
  assert.equal((await fetch(`${base}/mcp`)).status, 405);
  assert.equal((await fetch(`${base}/nope`)).status, 404);
  const big = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: { pad: "x".repeat(5000) } }),
  });
  assert.equal(big.status, 413);
});

test("rate limits per client", async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 25; i++) statuses.push((await fetch(`${base}/health`)).status);
  assert.ok(statuses.includes(429), statuses.join(","));
});

test("rate limits by the first X-Forwarded-For address", async () => {
  const db = openDb(":memory:");
  const proxied = createHttpServer({ store: () => new Store(db), version: "t", perMinute: 2, clientIpHeader: "x-forwarded-for", log: () => {} });
  await new Promise<void>((r) => proxied.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(proxied.address() as AddressInfo).port}/health`;
  const get = (xff: string) => fetch(url, { headers: { "x-forwarded-for": xff } }).then((r) => r.status);
  try {
    assert.deepEqual([await get("1.1.1.1, 9.9.9.9"), await get("1.1.1.1, 8.8.8.8"), await get("1.1.1.1, 9.9.9.9")], [200, 200, 429]);
    assert.equal(await get("2.2.2.2, 9.9.9.9"), 200, "another client behind the same proxy has its own limit");
  } finally {
    proxied.close();
  }
});
