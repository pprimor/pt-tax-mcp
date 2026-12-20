#!/usr/bin/env node
// Report how DRE and Portal das Finanças agree on the current text of each article:
// node bin/compare.ts [--db data/pt-tax.db] [CODE]
import { parseArgs } from "node:util";
import { openDb } from "../src/store/db.ts";
import { comparePortal } from "../src/portal/scrape.ts";

const { values, positionals } = parseArgs({ options: { db: { type: "string", default: "data/pt-tax.db" } }, allowPositionals: true });
const db = openDb(values.db!, { readOnly: true });
const rows = db.prepare(`select v.code, v.article, v.text dre, v.incomplete, v.revoked, p.revoked portal_revoked, p.text portal, p.notes
  from versions v join portal p on p.code = v.code and p.article = v.article
  where v.in_force_to is null and v.superseded = 0 and (? is null or v.code = ?) order by v.code, v.num, v.suffix`)
  .all(positionals[0] ?? null, positionals[0] ?? null) as any[];

let agree = 0;
for (const r of rows) {
  const label = `${r.code} ${r.article}`;
  if (r.portal_revoked || r.revoked) {
    if (r.portal_revoked && r.revoked) agree++;
    else console.log(`${label}: revoked per ${r.revoked ? "DRE" : "Portal"} only`);
    continue;
  }
  const c = comparePortal(r.dre, { text: r.portal, notes: r.notes });
  if (c.agree) agree++;
  else console.log(`${label}${r.incomplete ? " (DRE incomplete)" : ""}: ${Math.round(c.similarity * 100)}% similar; ` +
    `only in DRE [${c.onlyInA.join(" ")}], only in Portal [${c.onlyInB.join(" ")}]`);
}
console.log(`${agree}/${rows.length} articles agree`);
