import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseIasPortaria } from "../src/dre/ias.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`fixtures/${name}.json`, import.meta.url), "utf8"));

test("IAS portaria: amount, verbatim article, effects, provenance", () => {
  const v = parseIasPortaria(fixture("ias-2026"), 2026);
  assert.equal(v.amount, "537,13");
  assert.equal(v.article, "Artigo 2.º\nValor do indexante dos apoios sociais\nO valor do IAS para o ano de 2026 é de € 537,13.");
  assert.equal(v.effects, "Artigo 4.º\nProdução de efeitos\nA presente portaria produz efeitos a partir de 1 de janeiro de 2026.");
  assert.equal(v.diploma, "Portaria n.º 480-A/2025/1");
  assert.equal(v.url, "/dr/detalhe/portaria/480-a-2025-993056222");
  assert.equal(v.published, "2025-12-30");
});

test("IAS portaria: older wording, (euro) sign", () => {
  const v = parseIasPortaria(fixture("ias-2017"), 2017);
  assert.equal(v.amount, "421,32");
  assert.match(v.article, /^Artigo 2\.º\n.*\nO valor do indexante dos apoios sociais \(IAS\) para o ano de 2017 é de \(euro\) 421,32\.$/);
});

test("IAS portaria: a portaria for another year is refused", () => {
  assert.throws(() => parseIasPortaria(fixture("ias-2026"), 2025), /2026, not 2025/);
});

test("IAS portaria: unrecognised text is refused, not guessed", () => {
  const d = fixture("ias-2026");
  assert.throws(() => parseIasPortaria({ ...d, Texto: d.Texto.replace("O valor do IAS", "O IAS") }, 2026), /no sentence/);
});
