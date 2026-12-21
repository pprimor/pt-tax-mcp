import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { gzipSync } from "node:zlib";
import { ensureSnapshot } from "../src/snapshot.ts";

let base = "";
const server = createServer((req, res) => {
  if (req.url === "/ok") res.end(gzipSync("fresh"));
  else if (req.url === "/corrupt") res.end("not gzip");
  else res.writeHead(404).end();
});
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const dir = () => mkdtempSync(join(tmpdir(), "pt-tax-snap-"));
const age = (path: string, days: number) => {
  const t = new Date(Date.now() - days * 86_400_000);
  utimesSync(path, t, t);
};

test("downloads and gunzips a missing snapshot, creating the directory", async () => {
  const path = join(dir(), "sub", "pt-tax.db");
  await ensureSnapshot(path, `${base}/ok`);
  assert.equal(readFileSync(path, "utf8"), "fresh");
});

test("a failed first download throws and leaves nothing behind", async () => {
  const path = join(dir(), "pt-tax.db");
  await assert.rejects(ensureSnapshot(path, `${base}/missing`), /HTTP 404/);
  await assert.rejects(ensureSnapshot(path, `${base}/corrupt`));
  assert.equal(existsSync(path), false);
  assert.equal(existsSync(`${path}.tmp`), false);
});

test("a recent snapshot is left alone", async () => {
  const path = join(dir(), "pt-tax.db");
  writeFileSync(path, "old");
  age(path, 2);
  await ensureSnapshot(path, `${base}/ok`);
  assert.equal(readFileSync(path, "utf8"), "old");
});

test("a week-old snapshot is refreshed, and kept if the refresh fails", async () => {
  const path = join(dir(), "pt-tax.db");
  writeFileSync(path, "old");
  age(path, 8);
  await ensureSnapshot(path, `${base}/corrupt`);
  assert.equal(readFileSync(path, "utf8"), "old");
  await ensureSnapshot(path, `${base}/ok`);
  assert.equal(readFileSync(path, "utf8"), "fresh");
});

test("a shorter max age refreshes sooner", async () => {
  const path = join(dir(), "pt-tax.db");
  writeFileSync(path, "old");
  age(path, 2);
  await ensureSnapshot(path, `${base}/ok`, 86_400_000);
  assert.equal(readFileSync(path, "utf8"), "fresh");
});
