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
