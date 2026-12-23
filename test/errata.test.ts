import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { articlesOf } from "../src/dre/parse.ts";
import { correctDates, ERRATA, type Erratum, type Misdated, staleErrata } from "../src/errata.ts";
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

test("every EBF erratum names a DRE version that is current in the recorded consolidation", () => {
  const db = openDb(":memory:");
  const versions = ["ebf-20171229.json", "ebf-20181231.json", "ebf-current.json"].flatMap((f) => articlesOf(JSON.parse(fixture(f)), "Diploma > Anexo", "1989-07-01"));
  writeCode(db, "EBF", versions,
    { name: "EBF", legisId: "620928", url: "https://dre/ebf", eli: "", consolidatedOn: "2026-08-17" });
  const ebf = ERRATA.filter((e) => e.code === "EBF");
  assert.deepEqual(ebf.map((e) => e.article), ["59-D"]);
  assert.deepEqual(staleErrata(new Store(db), ebf), []);
  const typo = { ...ebf[0], olderVersions: ["1"] };
  assert.deepEqual(staleErrata(new Store(db), [typo]), [typo], "an older version DRE doesn't have is reported too");
});

test("every CIRC erratum names a DRE version that is current in the recorded consolidation", () => {
  const db = openDb(":memory:");
  const versions = ["circ-20141231.json", "circ-20160330.json", "circ-current.json"].flatMap((f) => articlesOf(JSON.parse(fixture(f)), "Diploma > Anexo", "2014-01-16"));
  writeCode(db, "CIRC", versions,
    { name: "CIRC", legisId: "571007", url: "https://dre/circ", eli: "", consolidatedOn: "2025-12-30" });
  const circ = ERRATA.filter((e) => e.code === "CIRC");
  assert.deepEqual(circ.map((e) => e.article).sort(), ["10", "51", "53", "60", "9"]);
  assert.deepEqual(staleErrata(new Store(db), circ), []);
});

const FIX: Misdated = { code: "EBF", article: "42", diploma: "Lei n.º 83-C/2013", wrong: "2004-01-01", right: "2014-01-01", evidence: "y" };

test("a date DRE mistyped is corrected in the version and in its history", () => {
  const data = JSON.parse(fixture("ebf-20131231.json"));
  const before = articlesOf(data, "Diploma > Anexo").find((a) => a.article === "42")!;
  assert.equal(before.inForceFrom, "2004-01-01", "the recorded data has DRE's typo");
  assert.deepEqual(correctDates(data, "Diploma > Anexo", [FIX]), [FIX]);
  const [a32, a42] = articlesOf(data, "Diploma > Anexo");
  assert.equal(a42.inForceFrom, "2014-01-01");
  assert.equal(a42.history[0].inForce, "2014-01-01");
  assert.equal(a42.revoked, true);
  assert.equal(a32.inForceFrom, "2004-01-01", "other articles are left alone");
});

test("a correction that no longer applies reports nothing and changes nothing", () => {
  const data = JSON.parse(fixture("ebf-20131231.json")), before = JSON.stringify(data);
  assert.deepEqual(correctDates(data, "Diploma > Anexo", [{ ...FIX, wrong: "1999-01-01" }]), []);
  assert.equal(JSON.stringify(data), before);
});
