import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeArticle } from "../src/store/query.ts";

test("article references", () => {
  assert.equal(normalizeArticle("68"), "68");
  assert.equal(normalizeArticle("Artigo 78.º-H"), "78-H");
  assert.equal(normalizeArticle("art. 2-a"), "2-A");
  for (const s of ["Lista II", "listas", "Listas I e II", "lista I"]) assert.equal(normalizeArticle(s), "LISTAS", s);
});
