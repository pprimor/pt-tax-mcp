// Pure functions turning DRE consolidated-text fragments into article versions.
import { htmlToMarkdown } from "../text.ts";

export interface Amendment {
  kind: string; // "Alterado", "Aditado", "Revogado", "Retificado", "Reposto em Vigor", ...
  byArticle: string | null; // article of the amending diploma, e.g. "Artigo 71.º"
  diploma: string; // "Lei n.º 73-A/2025"
  url: string | null; // DRE path of the amending diploma
  published: string; // YYYY-MM-DD
  /** "em vigor a partir de" date, when DRE gives one. */
  inForce: string | null;
  /** "produz efeitos a partir de" date: DRE's only hint of retroactivity. */
  effectsFrom: string | null;
}

export interface ArticleVersion {
  versionId: string; // DRE FragmentoVersao.Id: stable per version
  article: string; // "68", "2-A", "78-H"
  num: number;
  suffix: string;
  heading: string;
  path: string; // "Capítulo III" / "Capítulo II > Secção VII"
  text: string; // markdown
  inForceFrom: string; // YYYY-MM-DD
  published: string; // YYYY-MM-DD of the text's version (DataVersao)
  changedBy: Amendment | null; // the amendment that produced this version
  history: Amendment[]; // all amendments known when this version was fetched, newest first
  revoked: boolean;
  /** DRE gave no amendment for this fragment; its state was taken from its history (see articlesOf). */
  inferred: boolean;
  /** DRE gave no entry-into-force or effects date for the amendment: inForceFrom is its publication date. */
  inForceUnknown: boolean;
}

const NO_DATE = "1900-01-01";
const day = (s: string | undefined) => (s && !s.startsWith(NO_DATE) ? s.slice(0, 10) : null);

/** Named fragments kept alongside numbered articles; they sort after them. */
export const LISTS = "LISTAS"; // CIVA "Artigo Listas I e II": goods and services at reduced/intermediate rates
export const TGIS = "TGIS"; // CIS Tabela Geral do Imposto do Selo: the stamp duty rates, by verba

/** How each named fragment is shown, and how a user may refer to it ("lista II", "verba 17.1"). */
export const NAMED: Record<string, { label: string; refersTo: RegExp }> = {
  [LISTS]: { label: "Listas I e II", refersTo: /^\s*(?:artigo\s+)?listas?\b/i },
  [TGIS]: { label: "Tabela Geral do Imposto do Selo", refersTo: /^\s*(?:tgis|tabela|verbas?)\b/i },
};
const NAMED_NUM = 10_000;

/** "Artigo 78.º-H" → { article: "78-H", num: 78, suffix: "H" }; "Artigo Listas I e II" → { article: "LISTAS", … } */
export function parseArticleTitle(title: string): { article: string; num: number; suffix: string } | null {
  if (/^(?:Artigo\s+)?Listas?\b/i.test(title.trim())) return { article: LISTS, num: NAMED_NUM, suffix: "" };
  const m = title.trim().match(/^Artigo\s+(\d+)\.?\s*º?(?:\s*-\s*([A-Z]{1,2}))?$/);
  if (!m) return null;
  const suffix = m[2] ?? "";
  return { article: suffix ? `${m[1]}-${suffix}` : m[1], num: Number(m[1]), suffix };
}

/** One entry of `AlteracoesList`, e.g.
 *  `Alterado pelo/a Artigo 71.º do/a [L]<a href="/dr/detalhe/lei/73-a-2025-993270096" ...>Lei n.º 73-A/2025 - Diário da República n.º 250/2025, Suplemento, Série I de 2025-12-30</a>[/L], em vigor a partir de 2026-01-01` */
export function parseAmendment(raw: string): Amendment | null {
  const href = raw.match(/href="([^"]+)"/)?.[1] ?? null;
  const plain = raw.replace(/<[^>]+>/g, "").replace(/\[\/?L\]/g, "").replace(/\s+/g, " ").trim();
  const m = plain.match(/^(\S+(?: em Vigor)?) pel[oa](?:\/a)? (?:(.+?) do\/a )?(.+?) - Diário da República .*? de (\d{4}-\d{2}-\d{2})(.*)$/);
  if (!m) return null;
  const rest = m[5];
  return {
    kind: m[1],
    byArticle: m[2] ?? null,
    diploma: m[3].trim(),
    url: href,
    published: m[4],
    inForce: rest.match(/em vigor a partir de (\d{4}-\d{2}-\d{2})/)?.[1] ?? null,
    effectsFrom: rest.match(/produz efeitos a partir de (\d{4}-\d{2}-\d{2})/)?.[1] ?? null,
  };
}

/**
 * A fragment outside the code's root kept as one named article, such as CIS's Tabela Geral in
 * "Diploma > Anexo II". Versions in force before `from`, and amendments before it, are dropped:
 * for dates where DRE's history of the fragment is known to be wrong.
 */
export interface NamedFragment {
  article: string;
  fragment: string; // exact FullName
  from?: string; // YYYY-MM-DD
}

/**
 * Article versions in one consolidation response. `root` is the fragment path under which the
 * code itself lives ("Diploma > Anexo" when the code is annexed to the approving diploma); `base`
 * is the publication date of the base text, used for articles never amended.
 *
 * DRE sometimes re-emits a fragment with no amendment and no entry-into-force date, stamped with a
 * later DataVersao and, for revoked articles, the old pre-revocation text. Such a fragment is not a
 * new version: its state is the latest amendment in its own history (a snapshot's history only
 * reaches the snapshot's date), or the base text if it has none.
 */
export function articlesOf(data: any, root: string, base?: string, named: NamedFragment[] = []): ArticleVersion[] {
  const out: ArticleVersion[] = [];
  for (const frag of data.LegConsBase.List) {
    const c = frag.ConsolidacaoFragmento, v = frag.FragmentoVersao;
    const fullName: string = c.FullName ?? "";
    const n = named.find((x) => x.fragment === fullName);
    if (!n && !fullName.startsWith(root + " > ")) continue;
    const t = n ? { article: n.article, num: NAMED_NUM, suffix: "" } : parseArticleTitle(v.Tituo ?? "");
    if (!t) continue;
    const segments = n ? [""] : fullName.slice(root.length + 3).split(" > ");
    const from = n?.from ?? "";
    const history = ((frag.AlteracoesList?.List ?? []).map(parseAmendment).filter(Boolean) as Amendment[])
      .filter((h) => (h.inForce ?? h.effectsFrom ?? h.published) >= from);
    let own = c.AssociacaoDescription ? parseAmendment(c.AssociacaoDescription) : null;
    const published = day(v.DataVersao) ?? day(c.DataVersao) ?? "";
    // The snapshot at the base text's date labels an undated text with its article's latest amendment, published long after it.
    if (own && !day(v.DataEntradaVigor) && published && own.published > published) own = null;
    const latest = [...history].sort((a, b) => (b.inForce ?? b.published).localeCompare(a.inForce ?? a.published))[0] ?? null;
    const inferred = !own && !day(v.DataEntradaVigor);
    const changedBy = own ?? (inferred ? latest : null);
    // AssociacaoDescription carries no link; the same amendment in AlteracoesList does.
    if (changedBy && !changedBy.url) {
      changedBy.url = history.find((h) => h.diploma === changedBy.diploma && h.published === changedBy.published)?.url ?? null;
    }
    const text = htmlToMarkdown(v.Texto ?? "");
    const inForceFrom = day(v.DataEntradaVigor) ?? changedBy?.inForce ?? changedBy?.effectsFrom ?? changedBy?.published ?? base ?? published;
    if (inForceFrom < from) continue;
    out.push({
      versionId: String(v.Id),
      ...t,
      heading: (v.Epigrafe || c.Epigrafe || "").trim(),
      path: segments.slice(0, -1).join(" > "),
      text,
      inForceFrom,
      published,
      changedBy,
      history,
      revoked: changedBy?.kind === "Revogado" || /^\(?\s*revogad[oa]\s*\.?\s*\)?$/i.test(text),
      inferred,
      inForceUnknown: !day(v.DataEntradaVigor) && !!changedBy && !changedBy.inForce && !changedBy.effectsFrom,
    });
  }
  return out;
}

/** Every publication date at which the code changed: one snapshot per date recovers every version. */
export function publicationDates(articles: ArticleVersion[], since: string): string[] {
  const dates = new Set<string>();
  for (const a of articles) for (const h of a.history) if (h.published >= since) dates.add(h.published);
  return [...dates].sort();
}
