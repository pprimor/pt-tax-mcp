import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type CodeSource, findCode } from "../src/codes.ts";
import type { Dre } from "../src/dre/client.ts";
import { ingestCode } from "../src/dre/ingest.ts";
import { openDb, writeCode } from "../src/store/db.ts";
import { Store } from "../src/store/query.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`fixtures/${name}.json`, import.meta.url), "utf8"));

/** DRE with recorded consolidations: the republication's snapshot, and the current text for every other date. */
function recorded() {
  const asked: (string | undefined)[] = [];
  const dre = {
    consolidatedInfo: async () => ({ DiplomaFrag: { DiplomaLegisId: "620928", ELI: "eli" }, DiarioRepublica: { DataPublicacao: "1989-07-01T00:00:00Z" } }),
    consolidated: async (_: string, date?: string) => {
      asked.push(date);
      return fixture(date === "2008-06-26" ? "ebf-20080626" : date === "2013-12-31" ? "ebf-20131231" : "ebf-current");
    },
  } as unknown as Dre;
  return { dre, asked };
}

test("EBF: history starts at the 2008 republication, which renumbered the articles", async () => {
  const { dre, asked } = recorded();
  const r = await ingestCode(dre, findCode("EBF")!, () => {});
  assert.deepEqual(asked.slice(0, 2), [undefined, "2008-06-26"]);
  assert.ok(asked.slice(1).every((d) => d! >= "2008-06-26"), asked.join(" "));
  const a46 = r.versions.filter((v) => v.article === "46").sort((a, b) => a.inForceFrom.localeCompare(b.inForceFrom));
  assert.equal(a46[0].inForceFrom, "2008-07-01");
  assert.match(a46[0].heading, /^Prédios urbanos construídos/);
  // Before 2008, art. 46.º was another article: its amendments are not this one's.
  assert.equal(a46.at(-1)!.history.at(-1)!.diploma, "Decreto-Lei n.º 108/2008");
  // Arts. 1.º and 2.º kept their 2001 wording through the republication, and the amendment that gave it.
  assert.equal(r.versions.find((v) => v.article === "1")!.history.at(-1)!.diploma, "Decreto-Lei n.º 198/2001");
});

test("a code without a history start is read from its base publication", async () => {
  const { dre, asked } = recorded();
  const ebf = findCode("EBF")!;
  const whole: CodeSource = { ...ebf, dre: { ...ebf.dre, since: undefined } };
  await ingestCode(dre, whole, () => {});
  assert.equal(asked[1], "1989-07-01");
});

test("EBF: a revocation DRE misdated to 2004 takes effect in 2014", async () => {
  const { dre } = recorded();
  const r = await ingestCode(dre, findCode("EBF")!, () => {});
  const a42 = r.versions.filter((v) => v.article === "42");
  assert.ok(a42.every((v) => v.inForceFrom === (v.revoked ? "2014-01-01" : "2008-07-01")), a42.map((v) => v.inForceFrom).join(" "));
  assert.ok(a42.some((v) => v.revoked));
  // Art. 66.º-A isn't in these recordings: a correction that matches nothing is reported.
  assert.deepEqual(r.warnings.filter((w) => /misdate/.test(w)).map((w) => w.split(":")[0]), ["EBF 66-A"]);
});

test("EBF: a new amendment to an article older than the republication joins its amendment list", async () => {
  const { dre } = recorded();
  const consolidated = dre.consolidated.bind(dre);
  dre.consolidated = async (id: string, date?: string) => {
    const data = await consolidated(id, date);
    if (date && date < "2026-12-30") return data;
    // Art. 1.º, amended by a law to come.
    const frag = data.LegConsBase.List.find((x: any) => x.ConsolidacaoFragmento.FullName.startsWith("Diploma > Anexo > ") && x.FragmentoVersao.Tituo === "Artigo 1.º");
    const amendment = "Alterado pelo/a Artigo 9.º do/a [L]Lei n.º 99/2026  - Diário da República n.º 1/2026, Série I de 2026-12-30[/L], em vigor a partir de 2027-01-01";
    frag.FragmentoVersao = { ...frag.FragmentoVersao, Id: "new", DataEntradaVigor: "2027-01-01T00:00:00Z", DataVersao: "2026-12-30T00:00:00Z" };
    frag.ConsolidacaoFragmento.AssociacaoDescription = amendment;
    frag.AlteracoesList.List.unshift(amendment);
    return data;
  };
  const r = await ingestCode(dre, findCode("EBF")!, () => {});
  const db = openDb(":memory:");
  writeCode(db, "EBF", r.versions, r.info);
  assert.deepEqual((new Store(db).amendments("EBF", "1") as any[]).map((a) => a.diploma), ["Lei n.º 99/2026", "Decreto-Lei n.º 198/2001"]);
});

/** CIRC as recorded: arts. 9.º, 53.º, 87.º and 92.º at each date they changed on, up to 2016; the current text for later dates. */
function recordedCirc() {
  return {
    consolidatedInfo: async () => ({ DiplomaFrag: { DiplomaLegisId: "571007", ELI: "eli" }, DiarioRepublica: { DataPublicacao: "2014-01-16T00:00:00Z" } }),
    consolidated: async (_: string, date?: string) =>
      fixture(date === "2014-01-16" ? "circ-20140116" : date === "2014-03-13" ? "circ-20140313" : date === "2014-12-31" ? "circ-20141231" : date === "2014-10-31" ? "circ-20141031" : date === "2016-03-30" ? "circ-20160330" : "circ-current"),
  } as unknown as Dre;
}

test("CIRC: DL 162/2014 changed art. 92.º in 2014, not 1992, and never revoked art. 9.º", async () => {
  const r = await ingestCode(recordedCirc(), findCode("CIRC")!, () => {});
  const db = openDb(":memory:");
  writeCode(db, "CIRC", r.versions, r.info);
  const store = new Store(db);
  const spans = (a: string) => store.history("CIRC", a).map((v) => [v.in_force_from, v.in_force_to, v.changed_by, v.revoked]);
  assert.deepEqual(spans("92").slice(0, 2), [["2014-01-16", "2014-11-04", null, 0], ["2014-11-05", "2023-05-17", "Decreto-Lei n.º 162/2014", 0]]);
  assert.deepEqual(spans("9"), [["2014-01-16", "2016-03-30", null, 0], ["2016-03-31", null, "Lei n.º 7-A/2016", 0]]);
  assert.deepEqual((store.amendments("CIRC", "9") as any[]).map((a) => a.diploma), ["Lei n.º 7-A/2016"]);
  assert.deepEqual(r.warnings.filter((w) => /errata\.ts/.test(w)), []);
});

test("CIRC: when DRE removes the false revocation, the correction is reported as obsolete", async () => {
  const dre = recordedCirc(), consolidated = dre.consolidated.bind(dre);
  dre.consolidated = async (id: string, date?: string) => {
    const data = await consolidated(id, date), revocation = /^Revogado .*162\/2014/;
    data.LegConsBase.List = data.LegConsBase.List.filter((x: any) => !revocation.test(x.ConsolidacaoFragmento.AssociacaoDescription ?? ""));
    for (const x of data.LegConsBase.List) if (x.AlteracoesList?.List) x.AlteracoesList.List = x.AlteracoesList.List.filter((a: string) => !revocation.test(a));
    return data;
  };
  const r = await ingestCode(dre, findCode("CIRC")!, () => {});
  assert.deepEqual(r.warnings.filter((w) => /errata\.ts/.test(w)).map((w) => w.split(":")[0]), ["CIRC 9"]);
});

test("CIRC 87: the 23 % rate of 2014 and Lei 82-B/2014's 21 % from 2015, though DRE merges the two", async () => {
  const r = await ingestCode(recordedCirc(), findCode("CIRC")!, () => {});
  const db = openDb(":memory:");
  writeCode(db, "CIRC", r.versions, r.info);
  const store = new Store(db);
  const rate = (asOf: string) => store.article("CIRC", "87", asOf)!.inForce!.text.match(/taxa do IRC é de (\d+) %/)![1];
  assert.deepEqual(["2014-01-16", "2014-12-31", "2015-01-01", "2016-06-30"].map(rate), ["23", "23", "21", "21"]);
  const v = store.article("CIRC", "87", "2015-06-30")!.inForce!;
  assert.deepEqual([v.changed_by, v.published, v.changed_by_url], ["Lei n.º 82-B/2014", "2014-12-31", "/dr/detalhe/lei/82-b-2014-66016527"]);
  const diplomas = (store.amendments("CIRC", "87") as any[]).map((a) => a.diploma);
  assert.equal(diplomas.filter((d) => d === "Lei n.º 82-B/2014").length, 1);
  assert.ok(diplomas.includes("Declaração de Retificação n.º 18/2014"));
  assert.deepEqual(r.warnings.filter((w) => /errata\.ts/.test(w)), []);
});

test("CIRC 87: when DRE records Lei 82-B/2014 itself, the correction is not applied and is reported as obsolete", async () => {
  const dre = recordedCirc(), consolidated = dre.consolidated.bind(dre);
  dre.consolidated = async (id: string, date?: string) => {
    const data = await consolidated(id, date);
    for (const x of data.LegConsBase.List) {
      if (x.FragmentoVersao.Tituo === "Artigo 87.º" && x.AlteracoesList?.List?.length) {
        x.AlteracoesList.List.push("Alterado pelo/a Artigo 192.º do/a [L]Lei n.º 82-B/2014  - Diário da República n.º 252/2014, 1º Suplemento, Série I de 2014-12-31[/L], em vigor a partir de 2015-01-01");
      }
    }
    return data;
  };
  const r = await ingestCode(dre, findCode("CIRC")!, () => {});
  assert.deepEqual(r.warnings.filter((w) => /errata\.ts/.test(w)).map((w) => w.split(":")[0]), ["CIRC 87"]);
});
