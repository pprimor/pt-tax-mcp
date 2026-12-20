import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeArticle } from "../src/store/query.ts";

test("article references", () => {
  assert.equal(normalizeArticle("68"), "68");
  assert.equal(normalizeArticle("Artigo 78.º-H"), "78-H");
  assert.equal(normalizeArticle("art. 2-a"), "2-A");
  for (const s of ["Lista II", "listas", "Listas I e II", "lista I"]) assert.equal(normalizeArticle(s), "LISTAS", s);
});

test("Tabela Geral do Imposto do Selo references", () => {
  for (const s of ["TGIS", "tgis", "Tabela Geral", "tabela geral do imposto do selo", "verba 17.1", "Verbas"]) {
    assert.equal(normalizeArticle(s), "TGIS", s);
  }
  assert.equal(normalizeArticle("22"), "22");
});
