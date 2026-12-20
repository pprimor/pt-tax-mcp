import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { comparePortal, parseArticlePage, parseIndex } from "../src/portal/scrape.ts";

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");

test("index lists article pages only", () => {
  const urls = parseIndex(fixture("portal-cirs-index.html"), "cirs_rep", "irs");
  assert.ok(urls.length > 180, `${urls.length} urls`);
  assert.ok(urls.some((u) => u.endsWith("/cirs_rep/Pages/irs68.aspx")));
  assert.ok(urls.some((u) => u.endsWith("/irs78h.aspx")));
  assert.ok(!urls.some((u) => /indice|preambulo|default/i.test(u)));
  assert.ok(urls.every((u) => u.includes("/cirs_rep/Pages/")), "old-folder links are mapped to the current folder");
});

test("article page: number, heading, text with table", () => {
  const a = parseArticlePage(fixture("portal-irs68.html"), "https://example/irs68.aspx")!;
  assert.equal(a.article, "68");
  assert.equal(a.heading, "Taxas gerais");
  assert.match(a.text, /^1 - As taxas do imposto/);
  assert.match(a.text, /Até 8 342 \| 12,50/);
  assert.doesNotMatch(a.text, /Seguinte|Anterior|CAPÍTULO|\[\+ info\]/);
});

test("article pages with other markups", () => {
  const cases: [string, string, string, RegExp][] = [
    ["portal-irs1.html", "1", "Base do imposto", /^1 - O imposto sobre o rendimento das pessoas singulares/],
    ["portal-irs12b.html", "12-B", "Isenção de rendimentos das categorias A e B", /Artigo aditado pela Lei n\.º ?12\/2022/],
    ["portal-irs78h.html", "78-H", "Dedução de encargos com retribuição pela prestação de trabalho doméstico", /\S/],
  ];
  for (const [file, article, heading, body] of cases) {
    const a = parseArticlePage(fixture(file), file)!;
    assert.ok(a, file);
    assert.equal(a.article, article, file);
    assert.ok(a.heading.startsWith(heading), `${file}: ${a.heading}`);
    assert.match(a.text, body, file);
  }
});

test("Portal notes are split out and revocations detected", () => {
  const b = parseArticlePage(fixture("portal-irs2b.html"), "irs2b")!;
  assert.equal(b.article, "2-B");
  assert.equal(b.revoked, true, b.text);
  assert.match(b.notes, /329\.º da Lei n\.º 12\/2022/);

  const a = parseArticlePage(fixture("portal-irs12a.html"), "irs12a")!;
  assert.equal(a.revoked, false);
  assert.match(a.text, /^\(Artigo aditado pela Lei n\.º 71\/2018/);
  assert.match(a.notes, /Artigo 236\.º da Lei n\.º 82\/2023/);
  assert.doesNotMatch(a.text, /Artigo 236\.º da Lei n\.º 82\/2023/);
});

test("boilerplate notes are dropped", () => {
  const a = parseArticlePage(fixture("portal-irs68.html"), "irs68")!;
  assert.doesNotMatch(a.notes, /consulte aqui/);
});

test("CIVA pages: art. 18 table-row panel, art. 53 extra page, lists page", () => {
  const a18 = parseArticlePage(fixture("portal-iva18.html"), "iva18")!;
  assert.equal(a18.article, "18");
  assert.equal(a18.heading, "Taxas do imposto");
  assert.doesNotMatch(a18.text + a18.notes, /\[\+ info\]|Redações anteriores/);

  const a53 = parseArticlePage(fixture("portal-artigo-53-o-do-civa.html"), "artigo-53", "53")!;
  assert.equal(a53.article, "53");
  assert.match(a53.text, /Beneficiam da isenção do imposto/);

  const lists = parseArticlePage(fixture("portal-c-iva-listas.html"), "c-iva-listas", "LISTAS")!;
  assert.equal(lists.article, "LISTAS");
  assert.equal(lists.heading, "Listas I e II");
  assert.match(lists.text, /^LISTA I[\s\S]*1\.1\.5 - Pão;[\s\S]*LISTA II/);
  assert.doesNotMatch(lists.text, /ANEXO A|Regime especial para sujeitos passivos não estabelecidos/);
});

test("comparison tolerates body pushed into notes by a mid-article note, not missing numbers", () => {
  const one = "1 - Beneficiam da isenção do imposto os sujeitos passivos com sede ou domicílio em território nacional que não tenham atingido";
  const two = "2 - um volume de negócios anual em território nacional superior a 15 000 €, no ano civil anterior.";
  const dre = `${one}\n${two}`;
  assert.equal(comparePortal(dre, { text: one, notes: `Nota\n${two}` }).agree, true);
  assert.equal(comparePortal(dre, { text: one, notes: "" }).agree, false);
  assert.deepEqual(comparePortal(dre, { text: `${one}\n${two.replace("15 000", "14 500")}`, notes: "" }).onlyInB, ["14500"]);
});
