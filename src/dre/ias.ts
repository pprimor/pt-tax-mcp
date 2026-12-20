// The indexante dos apoios sociais (IAS), set each year by portaria (Lei 53-B/2006, art. 5.º).
// Read from DRE as published; the amount is taken from the portaria's own sentence, never computed.
import { IAS_PORTARIAS } from "../indexes.ts";
import { type Dre, ServiceChanged } from "./client.ts";

export interface IasValue {
  year: number;
  amount: string; // "537,13", as written
  article: string; // the article that sets it, verbatim
  effects: string | null; // the "Produção de efeitos" article, verbatim
  diploma: string; // "Portaria n.º 480-A/2025/1"
  url: string; // DRE path
  pdf: string;
  published: string;
}

// 2017–2019: "O valor do indexante dos apoios sociais (IAS) para o ano de 2017 é de (euro) 421,32."
// 2020 on: "O valor do IAS para o ano de 2026 é de € 537,13."
const VALUE = /O valor do (?:IAS|indexante dos apoios sociais \(IAS\)) para o ano de (\d{4}) é de (?:€|\(euro\)) ?(\d{3},\d{2})\./;

/** Split a diploma's plain text into "Artigo N.º\nHeading\nBody" blocks. Since 2020 DRE separates lines with blank ones. */
function articles(text: string): string[] {
  return text.replace(/\n\s*\n/g, "\n").split(/\n(?=Artigo \d+\.º\n)/).slice(1).map((a) => a.trim());
}

export function parseIasPortaria(d: any, year: number): IasValue {
  const arts = articles(d.Texto ?? "");
  const article = arts.find((a) => VALUE.test(a));
  if (!article) throw new ServiceChanged(`${d.Titulo}: no sentence "O valor do IAS para o ano de … é de …"`);
  const [, y, amount] = article.match(VALUE)!;
  if (Number(y) !== year) throw new ServiceChanged(`${d.Titulo.trim()} sets the IAS for ${y}, not ${year}`);
  // The signature follows the last article in the same block.
  const effects = arts.find((a) => /^Artigo \d+\.º\nProdução de efeitos\n/.test(a))?.split("\n").slice(0, 3).join("\n") ?? null;
  return {
    year, amount, article, effects,
    diploma: d.Titulo.trim(), url: d.LinkSitemap, pdf: d.URL_PDF, published: d.DataPublicacao.slice(0, 10),
  };
}

export async function ingestIas(dre: Dre, log: (m: string) => void = console.error): Promise<IasValue[]> {
  const out: IasValue[] = [];
  for (const p of IAS_PORTARIAS) {
    const v = parseIasPortaria(await dre.diploma("portaria", p.key), p.year);
    log(`IAS ${v.year}: € ${v.amount} (${v.diploma})`);
    out.push(v);
  }
  return out;
}
