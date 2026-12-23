import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { comparePortal, newestCitedAmendment, parseArticlePage, parseIndex, parseIndexPaths, whichIsNewer } from "../src/portal/scrape.ts";
import { articlesOf } from "../src/dre/parse.ts";
import { findCode } from "../src/codes.ts";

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

test("CIS index: article pages and the current chapters, which DRE doesn't have", () => {
  const html = fixture("portal-selo-index.html");
  const urls = parseIndex(html, "selo", "selo");
  assert.equal(urls.length, 77);
  assert.ok(urls.some((u) => u.endsWith("/selo/Pages/selo7a.aspx")));
  const paths = parseIndexPaths(html);
  assert.equal(paths.size, 77);
  assert.equal(paths.get("1"), "Capítulo I");
  assert.equal(paths.get("7-A"), "Capítulo II"); // zero-width space before "Artigo 7.º-A"
  assert.equal(paths.get("9"), "Capítulo III > Secção I"); // DRE: "Capítulo III" (1999's "Obrigações acessórias")
  assert.equal(paths.get("22"), "Capítulo IV"); // DRE: "Capítulo VI > Secção II"
  assert.equal(paths.get("25"), "Capítulo V > Secção II"); // "<b>Capítulo</b><b>V</b>"
  assert.equal(paths.get("52-A"), "Capítulo VIII > Secção I > Subsecção I");
  assert.equal(paths.get("61"), "Capítulo VIII > Secção II"); // a section resets its subsection
});

test("CIS article page with a footnote marker on its title", () => {
  const a = parseArticlePage(fixture("portal-selo63a.html"), "selo63a")!;
  assert.equal(a.article, "63-A");
  assert.equal(a.heading, "Levantamento de valores");
  assert.match(a.text, /^1 - Nenhuma pessoa singular ou coletiva pode autorizar/);
});

test("CIS Tabela Geral page: verbas as lines, revoked ones cut as DRE has them", () => {
  const t = parseArticlePage(fixture("portal-selo-tabgiselo.html"), "tabgiselo", "TGIS")!;
  assert.equal(t.article, "TGIS");
  assert.equal(t.heading, "Tabela Geral do Imposto do Selo");
  assert.match(t.text, /^1 – Aquisição de bens:/);
  assert.match(t.text, /\n17\.2\.2 – Crédito de prazo igual ou superior a um ano .*\.\.\. 1,76%\n/);
  assert.match(t.text, /\n30 – Criptoativos .*\.\.\. 4 %$/);
  // "( Revogada pela …)", "(verba 26 - Revogada pela …)": kept as a stub, sub-verbas dropped.
  for (const n of ["3", "13", "16", "26", "28"]) assert.match(t.text, new RegExp(`\\n${n} – \\(Revogada\\.\\)\\n`), n);
  assert.doesNotMatch(t.text, /\n(?:16\.1|26\.1|28\.1) –|Versão em vigor/);
  assert.match(t.notes, /^\*\*Nota :\*\*\(\*\) Produz efeitos a 1 de janeiro de 2020/);
  assert.doesNotMatch(t.notes, /Versão em vigor|dezembro de 2022/);

  // Against DRE's: two real differences remain, DRE's spliced 29.2 ("… 0,0125%. ou com intermediação … 4 %")
  // and Portal's "0.141%" for 0,141 % in 17.2.4.
  const dre = articlesOf(JSON.parse(fixture("cis-current.json")), "Diploma > Anexo I", "", [{ article: "TGIS", fragment: "Diploma > Anexo II" }])
    .find((a) => a.article === "TGIS")!;
  const cmp = comparePortal(dre.text, t);
  assert.equal(cmp.agree, false);
  assert.deepEqual(cmp.onlyInA.sort(), ["0,141", "4"]);
  assert.ok(cmp.onlyInB.includes("0.141"), cmp.onlyInB.join(" "));
});

test("comparison ignores paragraphs that are only a revocation placeholder", () => {
  const dre = "16 - As operações consideram-se tributadas em Portugal continental.\n17 - As prestações de serviços de transporte são tributáveis.";
  const portal = `${dre}\n\n18 -\n\n(Revogado pelo artigo 2.º do Decreto-Lei n.º 186/2009, de 12/08, com efeitos a partir de 01/01/2010)\n\n19 - Revogado.\n\n20 - (Revogado.)`;
  assert.deepEqual(comparePortal(dre, { text: portal, notes: "" }), { ...comparePortal(dre, { text: dre, notes: "" }) });
  assert.equal(comparePortal("6 - (Revogado.)\n7 - Texto.", { text: "7 - Texto.", notes: "" }).agree, true);
  assert.equal(comparePortal("i) [Revogada];\nj) Texto.", { text: "j) Texto.", notes: "" }).agree, true);
  // A paragraph with text is never a placeholder.
  assert.deepEqual(comparePortal(dre, { text: `${dre}\n18 - Revogado o regime de 2009.`, notes: "" }).onlyInB, ["18", "2009"]);
});

test("a paragraph number on its own line, with the text below it, is not a placeholder", () => {
  const dre = "3 - Os estabelecimentos públicos comunicam o valor dos encargos até 31 de janeiro.";
  assert.equal(comparePortal(dre, { text: "3 -\n\nOs estabelecimentos públicos comunicam o valor dos encargos até 31 de janeiro.", notes: "" }).agree, true);
});

test("Portal's en-dash placeholders are placeholders too", () => {
  assert.equal(comparePortal("4 - (Revogado.)\n5 - Texto.", { text: "4 – (Revogado)\n(Redação do Decreto-Lei nº 197/2012, de 24 de Agosto)\n\n5 - Texto.", notes: "" }).agree, true);
});

test("Portal's placeholder variants: split lines, stray punctuation, asterisked numbers", () => {
  const dre = "10 - (Revogado.)\n11 - (Revogado.)\n12 - (Revogado.)\n13 - Os rendimentos são tributados.";
  const portal = "10 -\n(Revogado.).\n\n(Revogação dada pela Lei n.º 82/2023, de 29 de dezembro)\n\n11 - (Revogado.)\n\n" +
    "12 -\n(Revogado.)(Revogação dada pela Lei n.º 82/2023, de 29 de dezembro)\n\n13* - Os rendimentos são tributados.";
  assert.equal(comparePortal(dre, { text: portal, notes: "" }).agree, true);
  assert.equal(comparePortal("13 - (Revogado.)\n14 - Texto.", { text: "13 - (Revogado)\n\n(Redacção do D.L. nº 197/2012, de 24 de Agosto) .\n\n14 - Texto.", notes: "" }).agree, true);
  assert.equal(comparePortal("4 - Texto.\n5 - (Revogado.)", { text: "4 - Texto.\n\n5  - (Revogado.)\n\n - ", notes: "" }).agree, true);
});

test("the newest amendment Portal cites in its provenance notes", () => {
  const text = "a) Por cada dependente € 600;\n(Redação da Lei n.º 7-A/2016 de 30 de março)\n\nb) Texto.\n(Redação da Lei n.º 106/2017, de 4 de setembro)\n" +
    "c) Texto. (rectificado pela Declaração de Rectificação n.º 44-A/2008, de 13/08)";
  assert.deepEqual(newestCitedAmendment(text), { law: "Lei n.º 106/2017", date: "2017-09-04" });
  assert.deepEqual(newestCitedAmendment("4 - Texto. (Redação do Decreto-Lei n.º 33/2025, de 24 de março)"), { law: "Decreto-Lei n.º 33/2025", date: "2025-03-24" });
  // Laws cited in the text itself, not as provenance, don't count.
  assert.equal(newestCitedAmendment("nos termos da Lei n.º 82/2023, de 29 de dezembro"), undefined);
});

test("when DRE and Portal differ, say which is newer if the dates show it", () => {
  const portal = { text: "1 - Texto. (Redação da Lei n.º 24-D/2022, de 30 de dezembro)", notes: "", retrieved_at: "2026-12-20T10:00:00Z" };
  assert.match(whichIsNewer({ changedBy: "Lei n.º 67/2026", published: "2026-11-16" }, portal)!,
    /Lei n\.º 67\/2026 \(published 2026-11-16\).*Lei n\.º 24-D\/2022 \(2022-12-30\).*Portal has probably not caught up/s);
  assert.match(whichIsNewer({ changedBy: "Lei n.º 12/2022", published: "2022-06-27" }, portal)!,
    /Portal cites Lei n\.º 24-D\/2022 \(2022-12-30\), newer than DRE's version \(Lei n\.º 12\/2022, published 2022-06-27\).*DRE may not have consolidated it yet/s);
  // Portal read before DRE's amendment was published: the dates can't tell.
  assert.equal(whichIsNewer({ changedBy: "Lei n.º 67/2026", published: "2026-11-16" }, { ...portal, retrieved_at: "2026-11-01T10:00:00Z" }), undefined);
  // An old amendment Portal doesn't cite says nothing: Portal doesn't annotate every paragraph, and it lags by weeks, not years.
  assert.equal(whichIsNewer({ changedBy: "Lei n.º 42/2016", published: "2016-12-28" }, { ...portal, text: "1 - Texto. (Redação da Lei n.º 7-A/2016, de 30 de março)" }), undefined);
  assert.equal(whichIsNewer({ changedBy: "Decreto-Lei n.º 287/2003", published: "2003-11-12" }, { ...portal, text: "1 - Texto." }), undefined);
  // Same law on both sides: no verdict.
  assert.equal(whichIsNewer({ changedBy: "Lei n.º 24-D/2022", published: "2022-12-30" }, portal), undefined);
});

test("EBF index: every article page, whatever its file name, and nothing else", () => {
  const { folder, prefix, pages } = findCode("EBF")!.portal!;
  const files = parseIndex(fixture("portal-ebf-index.html"), folder, prefix, pages).map((u) => u.split("/").at(-1)!);
  assert.equal(files.length, 127);
  for (const f of ["ebf-artigo-1-ordm-.aspx", "ebf-artigo-22-ordm.aspx", "ebf-artigo-24-ordm-a.aspx", "ebf-artigo-41-o-a.aspx", "bf66c.aspx", "ebf059j.aspx", "ebf46a.aspx"]) {
    assert.ok(files.includes(f), f);
  }
  assert.ok(!files.some((f) => /rfai|indice|lei|oe2010|leg-comp|regime|investimento/.test(f)), files.join(" "));
});

test("EBF article pages: a letter after a space, a footnote number on the title", () => {
  const a24 = parseArticlePage(fixture("portal-ebf24a.html"), "ebf24a")!;
  assert.equal(a24.article, "24-A");
  assert.equal(a24.heading, "Organismos de investimento coletivo de apoio ao arrendamento");
  assert.match(a24.text, /^1 - São tributados em IRS ou IRC/);
  const a62 = parseArticlePage(fixture("portal-ebf62.html"), "ebf62")!;
  assert.equal(a62.article, "62");
  assert.match(a62.heading, /^Dedução para efeitos da determinação do lucro tributável/);
  assert.equal(parseArticlePage(fixture("portal-ebf66c.html"), "bf66c")!.article, "66-C");
});

test("a revocation note in bold is a revocation", () => {
  const a = parseArticlePage(fixture("portal-ebf25.html"), "ebf25")!;
  assert.equal(a.article, "25");
  assert.equal(a.revoked, true, a.text);
});

test("a revoked paragraph whose note left only its full stop is a placeholder", () => {
  const portal = "1 - (Revogado pela Lei n.º 83-C/2013, de 31 de Dezembro).\n\n2 - (Revogado pela Lei n.º 83-C/2013, de 31 de Dezembro).\n\n3 - As SCR podem deduzir.";
  assert.equal(comparePortal("1 - (Revogado).\n2 - (Revogado).\n3 - As SCR podem deduzir.", { text: portal, notes: "" }).agree, true);
});

/** DRE's current text of a CIRC article, and Portal's page for it, as recorded. */
function circ(article: string, page: string) {
  const dre = articlesOf(JSON.parse(fixture("circ-current.json")), "Diploma > Anexo", "2014-01-16").find((a) => a.article === article);
  return { dre, portal: parseArticlePage(fixture(`portal-irc${page}.html`), page)! };
}

test("CIRC: revocations with a footnote marker, or kept by the republication, are revocations", () => {
  assert.equal(circ("35", "35").portal.revoked, true);
  assert.equal(circ("58", "58").portal.revoked, true);
  assert.equal(circ("60", "60").portal.revoked, false, "only n.º 2 is");
});

test("CIRC: transitional provisions after the text are notes, and a note that nothing changed is dropped", () => {
  const c = circ("51-C", "51c").portal;
  assert.match(c.notes, /As alterações introduzidas pela Lei n\.º 7-A\/2016/);
  assert.doesNotMatch(c.text, /aplicam-se às participações detidas/);
  assert.match(circ("48", "48").portal.notes, /Lei n\.º 21\/2021/);
  assert.equal(circ("60", "60").portal.notes, "");
});

const page = (...lines: string[]) => parseArticlePage(`<div id="BODYCONTENT"><p>Artigo 5.º</p><p>Titulo</p>${lines.map((l) => `<p>${l}</p>`).join("")}</div>`, "u")!;

test("the article goes on after a note in the middle of it", () => {
  const { portal } = circ("48", "48");
  assert.match(portal.text, /^b\*\) Os bens em que seja reinvestido/m);
  assert.match(portal.text, /^10 - Não são suscetíveis/m);
  assert.doesNotMatch(portal.text, /Lei n\.º 21\/2021/);
  assert.match(portal.notes, /^\(\*\) - Nos termos da Lei n\.º 21\/2021,[^]*retroagem a 1 de janeiro de 2020\.\)$/);
  const two = page("1 - Um:", "e) E;", "Nota: entra em vigor em 2020.", "f) F;", "j) J;", "Nota: outra.", "l) L.", "2 - Dois.");
  assert.equal(two.text, "1 - Um:\n\ne) E;\n\nf) F;\n\nj) J;\n\nl) L.\n\n2 - Dois.");
  assert.equal(two.notes, "Nota: entra em vigor em 2020.\n\nNota: outra.");
});

test("numbered paragraphs of a quoted transitional rule stay in the notes", () => {
  // Restarting, jumping, or, inside a quotation, looking like the article's next paragraph (CIRS 12-A)
  assert.equal(page("1 - Um.", "2 - Dois.", "Nota: Artigo 9.º da Lei n.º 1/2020:", "1 - Regra.", "3 - Outra.").text, "1 - Um.\n\n2 - Dois.");
  assert.equal(page("1 - Um.", "2 - Dois.", "Nota: Artigo 9.º da Lei n.º 1/2020:", "7 - Regra.").text, "1 - Um.\n\n2 - Dois.");
  assert.equal(page("1 - Um.", "2 - Dois.", "Nota: Artigo 236.º:", "“Disposição transitória", "[…]", "3 - Regra.").text, "1 - Um.\n\n2 - Dois.");
  assert.equal(page("1 - Um.", "Nota: Artigo 9.º:", "a) Regra.").text, "1 - Um.");
});

test("a transitional rule after a dropped link note is kept", () => {
  const link = "Nota: consulte aqui o mesmo artigo na redação anterior";
  for (const rule of ["(*) As alterações introduzidas pela Lei n.º 7-A/2016 aplicam-se às participações detidas.", "Disposição transitória: aplica-se a 2016.", "(*) Nos termos da Lei n.º 21/2021, fica suspenso o prazo."]) {
    assert.equal(page("1 - Um.", link, rule).notes, rule);
  }
});
