import { test } from "node:test";
import assert from "node:assert/strict";
import { compareTexts, htmlToMarkdown, withoutAnnotations } from "../src/text.ts";

test("tables keep their columns through rowspan/colspan", () => {
  const md = htmlToMarkdown(
    '<table><tr><td rowspan="2">Rendimento</td><td colspan="2">Taxas</td></tr><tr><td>A</td><td>B</td></tr><tr><td>Até 8&#160;342</td><td>12,50</td><td>12,500</td></tr></table>',
  );
  assert.equal(md, "| Rendimento | Taxas |  |\n| --- | --- | --- |\n|  | A | B |\n| Até 8 342 | 12,50 | 12,500 |");
});

test("comparison ignores formatting but not amounts", () => {
  const dre = "1 - As taxas (euro):\n| Até 8 342 | 12,50 |\n2 - Quando superior a 8059 €, é dividido em duas partes.";
  assert.equal(compareTexts(dre, "1 — As  taxas (euro): Até 8342 12,50 2 - Quando superior a 8 059 €, é dividido em duas partes.").agree, true);
  const stale = compareTexts(dre, "1 - As taxas (euros): Até 8 059 13,00 2 - Quando superior a 8 059 €, é dividido em duas partes.");
  assert.equal(stale.agree, false);
  assert.deepEqual(stale.onlyInA, ["8342", "12,50"]);
  assert.deepEqual(stale.onlyInB, ["13,00", "8059"]);
});

test("annotations are stripped, even with nested parentheses", () => {
  assert.equal(
    withoutAnnotations("f) (Revogada.)(Revogação pelo artº 3º , alinea c) do Decreto-Lei n.º 57/2024, de 10 de setembro)").trim(),
    "f) (Revogada.)",
  );
  assert.equal(withoutAnnotations("a) Alienação; (Redação da Lei n.º 75-B/2020, de 31 de dezembro)").trim(), "a) Alienação;");
  assert.equal(withoutAnnotations("taxa de 28 %").trim(), "taxa de 28 %");
});

test("Portal footnote markers and their one-paren notes are stripped", () => {
  assert.equal(withoutAnnotations("7(*)() - São excluídos (*)Redação do Decreto-Lei n.º 97/2026, de 20 de maio)").trim(), "7 - São excluídos");
});

test("Portal's hand-typed provenance variants are stripped", () => {
  for (const s of [
    "aquisições.(*)(anterior nº14)-Redação do Decreto-Lei n.º 97/2026, de 20 de maio)",
    "aquisições. (*) -\nRedação do Decreto-Lei n.º 97/2026, de 20 de maio)",
    "aquisições.\n(*)(Redação do Decreto-Lei\nn.º 97/2026, de 20 de maio)",
  ]) assert.equal(withoutAnnotations(s).trim(), "aquisições.", s);
});

test("pre-reform spelling of provenance notes", () => {
  assert.equal(withoutAnnotations("emissão;\n(Redacção do D.L.nº 197/2012, de 24 de Agosto, com entrada em vigor em 1 de Janeiro de 2013)").trim(), "emissão;");
});

test("Portal's abbreviated provenance in the Tabela Geral do Selo", () => {
  assert.equal(withoutAnnotations("em função do prazo: Red.Lei nº 12-A/2010, de 30/06)").trim(), "em função do prazo:");
  assert.equal(withoutAnnotations("sobre o valor cobrado: Red.Lei nº 12-A/2010, de 30/06 - anterior verba 17.2").trim(), "sobre o valor cobrado:- anterior verba 17.2");
});

test("Portal's rectification notes are stripped", () => {
  assert.equal(
    withoutAnnotations("nos termos do artigo 88.º do CPPT. (rectificado pela Declaração de Rectificação n.º 44-A/2008, de 13/08)").trim(),
    "nos termos do artigo 88.º do CPPT.");
  assert.equal(withoutAnnotations("a área bruta.( Declaração de Retificação n.º 26/2026/1, de 13/07)").trim(), "a área bruta.");
});

test("Portal's asterisked provenance without an opening paren is stripped", () => {
  assert.equal(
    withoutAnnotations("notificadas ao sujeito passivo no prazo de 10 dias.\n\n*Aditado pela Lei n.º 83-C/2013, de 31 de dezembro)").trim(),
    "notificadas ao sujeito passivo no prazo de 10 dias.");
});

test("Portal's provenance lines in bold, with dashes, asterisks or for a heading are stripped", () => {
  const body = "sendo alternativa face a essas consignações.";
  for (const note of [
    "** Artigo aditado pela** **Lei n.º 7-A/2016 de 30 de março**",
    " - Artigo aditado pela Lei n.º 24-D/2022, de 30/12",
    "* Epígrafe alterada pelo Decreto-Lei n.º 41/2016, de 1 de agosto",
  ]) assert.equal(withoutAnnotations(`${body}\n\n${note}`).trim(), body, note);
});

test("Portal's bracketed provenance is stripped, on its own line or after the text", () => {
  assert.equal(withoutAnnotations("o disposto no artigo anterior. \n\n[ - Aditado pela Lei n.º 66-B/2012 de 31 de dezembro]").trim(), "o disposto no artigo anterior.");
  assert.equal(withoutAnnotations("j) Nos cheques, o titular da conta; [Anterior alínea i) - Redação da Lei n.º 22/2017, de 23 de maio]").trim(),
    "j) Nos cheques, o titular da conta;");
});

test("Portal's abbreviated rectification note is stripped", () => {
  assert.equal(withoutAnnotations("consoante o que for maior.\n(Red.Decl.Rectificação nº 4/2004, de 9 de Janeiro)").trim(), "consoante o que for maior.");
});

test("Portal's provenance lines and brackets led by a (*) footnote marker, verbatim from the pages", () => {
  assert.equal(withoutAnnotations("signações.\n\n**(*) Artigo aditado pela** **Lei n.º 7-A/2016 de 30 de março**").trim(), "signações.");
  assert.equal(withoutAnnotations("mercado.»\n\n(*) - Artigo aditado pela Lei n.º 24-D/2022, de 30/12").trim(), "mercado.»");
  assert.equal(withoutAnnotations("anterior.\n\n[(*) - Aditado pela Lei n.º 66-B/2012 de 31 de dezembro]\n____").trim(), "anterior.\n\n\n____");
});

test("Portal's renumbering notes, and a provenance line run into the law's name, verbatim from the EBF pages", () => {
  assert.equal(withoutAnnotations("a) Texto;\n– Renumerado pela Lei n.º 71/2018, de 31/12)\nb) Texto.\nRenumerado pela Lei n.º 71/2018, de 31/12)").replace(/\s+/g, " ").trim(), "a) Texto; b) Texto.");
  assert.equal(withoutAnnotations("(**)Aditados peloDecreto-Lei n.º 167/2026, de 17 de").trim(), "");
});

test("the older spelling and former names of bodies are not differences", () => {
  const now = "A Autoridade Tributária e Aduaneira deteta, com exceção das atividades letivas, a receção de ativos por despacho do membro do Governo responsável pela área das finanças.";
  const before = "A Direcção-Geral dos Impostos detecta, com excepção das actividades lectivas, a recepção de activos por despacho do Ministro das Finanças.";
  assert.equal(compareTexts(now, before).similarity, 1);
  assert.ok(compareTexts(now, before.replace("excepção", "inclusão")).similarity < 1);
});

test("Portal's abbreviated rectification note, verbatim from the CIRC pages", () => {
  assert.equal(withoutAnnotations("capital social; ou (Red. da Dec.Retificação n.º 18/2014, de 13 de março)").trim(), "capital social; ou");
});
