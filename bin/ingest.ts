#!/usr/bin/env node
// Build the SQLite snapshot from scratch: node bin/ingest.ts [--db data/pt-tax.db] [CODE ... | IAS]
// Writes to <db>.tmp and renames on success, so a failed run never leaves a half-built snapshot.
import { mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { CODES, findCode } from "../src/codes.ts";
import { Dre } from "../src/dre/client.ts";
import { ingestIas } from "../src/dre/ias.ts";
import { ingestCode } from "../src/dre/ingest.ts";
import { staleErrata } from "../src/errata.ts";
import { scrapeCode } from "../src/portal/scrape.ts";
import { openDb, setPortalPaths, writeCode, writeIas, writePortal } from "../src/store/db.ts";
import { Store } from "../src/store/query.ts";

const { values, positionals } = parseArgs({
  options: { db: { type: "string", default: "data/pt-tax.db" } },
  allowPositionals: true,
});

const wanted = positionals.filter((id) => id.toUpperCase() !== "IAS");
const withIas = !positionals.length || wanted.length < positionals.length;
const codes = positionals.length ? wanted.map((id) => findCode(id) ?? fail(`unknown code ${id}`)) : CODES;
mkdirSync(dirname(values.db!), { recursive: true });
const tmp = values.db + ".tmp";
rmSync(tmp, { force: true });
const db = openDb(tmp);
const dre = new Dre();
const warnings: string[] = [];

for (const code of codes) {
  const r = await ingestCode(dre, code);
  writeCode(db, code.id, r.versions, r.info);
  warnings.push(...r.warnings);
  const n = db.prepare("select count(distinct article) a, count(*) v from versions where code = ?").get(code.id) as any;
  console.error(`${code.id}: ${n.a} articles, ${n.v} versions from ${r.snapshots} snapshots`);
  const { articles: portal, paths } = await scrapeCode(code);
  writePortal(db, code.id, portal);
  if (code.portal) {
    console.error(`${code.id}: ${portal.length} Portal das Finanças articles`);
    // Portal pages are hand-edited; a big drop means the markup changed under the parser.
    if (portal.length < 0.9 * n.a) fail(`${code.id}: only ${portal.length} Portal articles for ${n.a} DRE articles`);
    if (paths) {
      const missing = setPortalPaths(db, code.id, paths);
      if (missing.length) warnings.push(`${code.id}: no chapter on the Portal index for art. ${missing.join(", ")}`);
    }
  }
}
if (withIas) writeIas(db, await ingestIas(dre));
db.prepare("insert or replace into meta (key, value) values ('built_at', ?)").run(new Date().toISOString());
for (const e of staleErrata(new Store(db))) {
  warnings.push(`${e.code} ${e.article}: DRE replaced or corrected version ${[e.dreVersion, ...(e.olderVersions ?? [])].join(" or ")}, named in src/errata.ts. ` +
    "Check whether DRE fixed the error, then update or delete the entry.");
}
db.close();
renameSync(tmp, values.db!);
console.error(`${dre.requests} DRE requests → ${values.db}`);
for (const w of warnings) console.error("warning:", w);

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}
