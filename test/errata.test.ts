import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { articlesOf } from "../src/dre/parse.ts";
import { ERRATA, type Erratum, staleErrata } from "../src/errata.ts";
import { openDb, writeCode } from "../src/store/db.ts";
import { Store } from "../src/store/query.ts";

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");

function civaStore(): Store {
  const db = openDb(":memory:");
  writeCode(db, "CIVA", articlesOf(JSON.parse(fixture("civa-current.json")), "Diploma > Anexo IV"),
    { name: "Código do IVA", legisId: "449902", url: "https://dre/civa", eli: "", consolidatedOn: "2026-05-20" });
  return new Store(db);
}

test("every CIVA erratum names a DRE version that is current in the recorded consolidation", () => {
  const civa = ERRATA.filter((e) => e.code === "CIVA");
  assert.ok(civa.length >= 2);
  assert.deepEqual(staleErrata(civaStore(), civa), []);
});

test("an erratum whose DRE version is no longer current is reported stale; codes not in the snapshot are skipped", () => {
  const gone: Erratum = { code: "CIVA", article: "18", dreVersion: "1", issue: "x", evidence: "y" };
  const absent: Erratum = { code: "CIRC", article: "1", dreVersion: "1", issue: "x", evidence: "y" };
  assert.deepEqual(staleErrata(civaStore(), [gone, absent]), [gone]);
});
