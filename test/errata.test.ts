import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { articlesOf } from "../src/dre/parse.ts";
import { correctDates, ERRATA, erratumFor, type Erratum, type Misdated, staleErrata } from "../src/errata.ts";
import { openDb, writeCode } from "../src/store/db.ts";
import { Store } from "../src/store/query.ts";

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");

function circVersions() {
  return ["circ-20141231.json", "circ-20160330.json", "circ-current.json"].flatMap((f) => articlesOf(JSON.parse(fixture(f)), "Diploma > Anexo", "2014-01-16"));
}

function circStore(versions = circVersions()): Store {
  const db = openDb(":memory:");
  writeCode(db, "CIRC", versions, { name: "CIRC", legisId: "571007", url: "https://dre/circ", eli: "", consolidatedOn: "2025-12-30" });
  return new Store(db);
}

const CIRC = ERRATA.filter((e) => e.code === "CIRC");
const circ = (article: string) => CIRC.find((e) => e.article === article)!;

/** The recorded CIRC with one version's text corrected in place, under the same id. */
function corrected(id: string, from: string, to: string): Store {
  const versions = circVersions();
  const hits = versions.filter((v) => v.versionId === id);
  assert.ok(hits.length, id);
  for (const v of hits) {
    assert.ok(v.text.includes(from), from);
    v.text = v.text.replace(from, to);
  }
  return circStore(versions);
}

test("an erratum whose DRE version is no longer current is reported stale; codes not in the snapshot are skipped", () => {
  const gone: Erratum = { ...circ("60"), dreVersion: "1" };
  const absent: Erratum = { ...circ("60"), code: "CIVA" };
  assert.deepEqual(staleErrata(circStore(), [gone, absent]), [gone]);
});

test("an error DRE corrects in place, keeping the version's id, is stale and no longer reported", () => {
  const e = circ("60");
  const store = corrected(e.dreVersion, "2 - A notificação a que se refere o número anterior", "2 - (Revogado.)");
  assert.deepEqual(staleErrata(store, CIRC), [e]);
  assert.equal(erratumFor("CIRC", "60", store.history("CIRC", "60").at(-1)!), undefined);
  assert.equal(erratumFor("CIRC", "60", circStore().history("CIRC", "60").at(-1)!), e);
});

test("when DRE corrects only one of an article's errors, the entry is stale but the rest is still reported", () => {
  const e = circ("9");
  const store = corrected(e.dreVersion, "Instituto de Gestão da Tesouraria e do Crédito Público", "Agência de Gestão da Tesouraria e da Dívida Pública - IGCP, E. P. E.");
  assert.deepEqual(staleErrata(store, CIRC), [e]);
  assert.equal(erratumFor("CIRC", "9", store.history("CIRC", "9").at(-1)!), e);
});

test("a correction in place of an older version is reported stale too", () => {
  const e = circ("53");
  assert.deepEqual(staleErrata(corrected(e.olderVersions![0], "2 - Os prejuízos fiscais apurados", "2 - Para efeitos"), CIRC), [e]);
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
  assert.deepEqual(CIRC.map((e) => e.article).sort(), ["10", "51", "53", "60", "9"]);
  assert.deepEqual(staleErrata(circStore(), CIRC), []);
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
