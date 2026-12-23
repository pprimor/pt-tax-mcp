import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { articlesOf, parseAmendment, parseArticleTitle, publicationDates } from "../src/dre/parse.ts";
import { openDb, writeCode } from "../src/store/db.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`fixtures/${name}.json`, import.meta.url), "utf8"));
const ROOT = "Diploma > Anexo";

test("article titles", () => {
  assert.deepEqual(parseArticleTitle("Artigo 68.º"), { article: "68", num: 68, suffix: "" });
  assert.deepEqual(parseArticleTitle("Artigo 78.º-H"), { article: "78-H", num: 78, suffix: "H" });
  assert.equal(parseArticleTitle("Capítulo III"), null);
});

test("amendment with in-force date", () => {
  const a = parseAmendment(
    'Alterado pelo/a Artigo 71.º do/a [L]<a rel ="nofollow" href="/dr/detalhe/lei/73-a-2025-993270096" target="_blank" title=Lei n.º 73-A/2025  - Diário da República n.º 250/2025, Suplemento, Série I de 2025-12-30">Lei n.º 73-A/2025  - Diário da República n.º 250/2025, Suplemento, Série I de 2025-12-30</a>[/L], em vigor a partir de 2026-01-01',
  );
  assert.deepEqual(a, {
    kind: "Alterado", byArticle: "Artigo 71.º", diploma: "Lei n.º 73-A/2025", url: "/dr/detalhe/lei/73-a-2025-993270096",
    published: "2025-12-30", inForce: "2026-01-01", effectsFrom: null,
  });
});

test("amendment with effects date (retroactivity hint)", () => {
  const a = parseAmendment("Aditado pelo/a Artigo 231.º do/a [L]Lei n.º 82/2023  - Diário da República n.º 250/2023, Série I de 2023-12-29[/L], produz efeitos a partir de 2024-01-01");
  assert.equal(a?.kind, "Aditado");
  assert.equal(a?.effectsFrom, "2024-01-01");
  assert.equal(a?.inForce, null);
});

test("only the code's own articles, not the approving law's", () => {
  const arts = articlesOf(fixture("cirs-current"), ROOT);
  assert.deepEqual(arts.map((a) => a.article), ["1", "2-A", "68", "78-H", "79"]);
  const a68 = arts.find((a) => a.article === "68")!;
  assert.equal(a68.heading, "Taxas gerais");
  assert.equal(a68.path, "Capítulo III");
  assert.equal(a68.inForceFrom, "2026-01-01");
  assert.equal(a68.changedBy?.diploma, "Lei n.º 73-A/2025");
  assert.match(a68.text, /\| Até 8 342 \| 12,50 \| 12,500 \|/);
  assert.ok(a68.history.length >= 10);
});

test("snapshot by publication date gives the older version", () => {
  const a68 = articlesOf(fixture("cirs-20250601"), ROOT).find((a) => a.article === "68")!;
  assert.equal(a68.inForceFrom, "2025-01-01");
  assert.equal(a68.changedBy?.diploma, "Lei n.º 45-A/2024");
  assert.match(a68.text, /\| Até 8 059 \| 13,00 \|/);
});

test("revoked articles are flagged", () => {
  const a79 = articlesOf(fixture("cirs-current"), ROOT).find((a) => a.article === "79")!;
  assert.equal(a79.revoked, true, a79.text);
});

test("publication dates to snapshot", () => {
  const dates = publicationDates(articlesOf(fixture("cirs-current"), ROOT), "2015-01-01");
  assert.ok(dates.includes("2025-07-22") && dates.includes("2025-12-30"));
  assert.deepEqual(dates, [...dates].sort());
});

test("CIVA: code under Anexo IV, RITI under Anexo V, lists kept as LISTAS", () => {
  const data = fixture("civa-current");
  const civa = articlesOf(data, "Diploma > Anexo IV");
  assert.deepEqual(civa.map((a) => a.article), ["1", "18", "53", "LISTAS"]);
  const a18 = civa.find((a) => a.article === "18")!;
  assert.match(a18.text, /lista i anexa a este diploma, a taxa de 6 %/);
  assert.match(a18.text, /a taxa de 23 %/);
  const lists = civa.find((a) => a.article === "LISTAS")!;
  assert.equal(lists.path, "");
  assert.match(lists.text, /LISTA I[\s\S]*1\.1\.5 – Pão[\s\S]*LISTA II/);
  assert.deepEqual(articlesOf(data, "Diploma > Anexo V").map((a) => a.article), ["1", "18"]);
});

test("list titles", () => {
  assert.equal(parseArticleTitle("Artigo Listas I e II")?.article, "LISTAS");
  assert.equal(parseArticleTitle("Artigo 18.º")?.article, "18");
});

test("a re-emitted fragment takes its state from its history, not its stamp", () => {
  const data = fixture("cirs-current");
  const frag = data.LegConsBase.List.find((x: any) => x.FragmentoVersao.Tituo === "Artigo 68.º" && x.ConsolidacaoFragmento.FullName.includes("Anexo"));
  // What DRE does for CIVA art. 43.º: no association, no entry-into-force date, a later DataVersao.
  const reemitted = structuredClone(frag);
  reemitted.FragmentoVersao.Id = "re-emitted";
  reemitted.ConsolidacaoFragmento.AssociacaoDescription = "";
  reemitted.FragmentoVersao.DataEntradaVigor = "1900-01-01T00:00:00";
  reemitted.FragmentoVersao.DataVersao = "2026-03-27T00:00:00Z";
  const [v] = articlesOf({ LegConsBase: { List: [reemitted] } }, ROOT, "2014-12-31");
  assert.equal(v.inferred, true);
  assert.equal(v.inForceFrom, "2026-01-01"); // Lei 73-A/2025, the latest amendment in its history
  assert.equal(v.changedBy?.diploma, "Lei n.º 73-A/2025");

  // Stored next to the real version, it collapses into it.
  const db = openDb(":memory:");
  writeCode(db, "CIRS", [...articlesOf(data, ROOT, "2014-12-31"), v], { name: "", legisId: "", url: "", eli: "", consolidatedOn: "" });
  const rows = db.prepare("select in_force_from from versions where code = 'CIRS' and article = '68' and superseded = 0").all();
  assert.equal(rows.length, 1);
});

test("an amendment DRE gives no in-force date for is dated from publication and flagged", () => {
  const data = fixture("cirs-current");
  const a68 = articlesOf(data, ROOT).find((a) => a.article === "68")!;
  assert.equal(a68.inForceUnknown, false);

  const frag = structuredClone(data.LegConsBase.List.find((x: any) => x.FragmentoVersao.Tituo === "Artigo 68.º" && x.ConsolidacaoFragmento.FullName.includes("Anexo")));
  // What DRE returned for CIRS art. 78.º-A after Lei 67/2026: an amendment with no "em vigor" date.
  const amendment = "Alterado pelo/a Artigo 2.º do/a [L]Lei n.º 98/2026  - Diário da República n.º 1/2026, Série I de 2026-11-16[/L]";
  frag.FragmentoVersao.Id = "no-in-force-date";
  frag.ConsolidacaoFragmento.AssociacaoDescription = amendment;
  frag.FragmentoVersao.DataEntradaVigor = "1900-01-01T00:00:00";
  frag.FragmentoVersao.DataVersao = "2026-11-16T00:00:00Z";
  frag.AlteracoesList.List.unshift(amendment);
  const [v] = articlesOf({ LegConsBase: { List: [frag] } }, ROOT, "2014-12-31");
  assert.equal(v.changedBy?.diploma, "Lei n.º 98/2026");
  assert.equal(v.inForceFrom, "2026-11-16");
  assert.equal(v.inForceUnknown, true);
});

test("a re-emitted revoked fragment stays revoked", () => {
  const data = fixture("cirs-current");
  const frag = structuredClone(data.LegConsBase.List.find((x: any) => x.FragmentoVersao.Tituo === "Artigo 68.º" && x.ConsolidacaoFragmento.FullName.includes("Anexo")));
  frag.ConsolidacaoFragmento.AssociacaoDescription = "";
  frag.FragmentoVersao.DataEntradaVigor = "1900-01-01T00:00:00";
  frag.AlteracoesList.List.unshift("Revogado pelo/a Artigo 199.º do/a [L]Lei n.º 99/2026  - Diário da República n.º 1/2026, Série I de 2026-06-30[/L], em vigor a partir de 2026-07-01");
  const [v] = articlesOf({ LegConsBase: { List: [frag] } }, ROOT, "2014-12-31");
  assert.equal(v.revoked, true);
  assert.equal(v.inForceFrom, "2026-07-01");
});

const CIS_TGIS = [{ article: "TGIS", fragment: "Diploma > Anexo II", from: "2023-01-01" }];

test("CIS: articles under Anexo I, the Tabela Geral from Anexo II as TGIS, Anexo III ignored", () => {
  const cis = articlesOf(fixture("cis-current"), "Diploma > Anexo I", "1999-09-11", CIS_TGIS);
  assert.deepEqual(cis.map((a) => a.article), ["1", "7-A", "9", "22", "TGIS"]);
  const t = cis.find((a) => a.article === "TGIS")!;
  assert.equal(t.heading, "Tabela Geral do Imposto do Selo");
  assert.equal(t.path, "");
  assert.equal(t.num, 10_000);
  assert.equal(t.inForceFrom, "2023-01-01");
  assert.equal(t.changedBy?.diploma, "Lei n.º 24-D/2022");
  assert.match(t.text, /17\.2\.1 – Crédito de prazo inferior a um ano — por cada mês ou fração — 0,141 %/);
  assert.match(t.text, /30 - Criptoativos/);
  // Amendments before the cut-off are DRE's broken half-history: dropped.
  assert.deepEqual(t.history.map((h) => h.diploma), ["Lei n.º 24-D/2022"]);
});

test("CIS: a Tabela Geral version before the cut-off is not served", () => {
  // In this 2021 snapshot DRE's Anexo II still has the 2016 rates (17.2.1 at 0,07 %); Anexo III has the 2020 ones, truncated.
  const cis = articlesOf(fixture("cis-20210101"), "Diploma > Anexo I", "1999-09-11", CIS_TGIS);
  assert.deepEqual(cis.map((a) => a.article), ["1", "9", "22"]);
  // Without the named fragment, nothing outside the root is read.
  assert.ok(!articlesOf(fixture("cis-current"), "Diploma > Anexo I").some((a) => a.article === "TGIS"));
});

test("a base text DRE labels with a later amendment is still the base text", () => {
  // DRE's snapshot at the publication date gives art. 87.º's 2014 wording the amendment of Lei 45-A/2024.
  const v = articlesOf(fixture("circ-20140116"), ROOT, "2014-01-16").find((a) => a.article === "87")!;
  assert.match(v.text, /23 %/);
  assert.deepEqual([v.inForceFrom, v.changedBy], ["2014-01-16", null]);
});
