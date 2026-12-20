// Portal das Finanças codes: server-rendered SharePoint, one page per article. Not the official
// text, but AT's own consolidation — the cross-check for DRE, and the only source for tables DRE
// replaced with "(ver documento original)".
import { parse } from "node-html-parser";
import type { CodeSource } from "../codes.ts";
import { LISTS, parseArticleTitle } from "../dre/parse.ts";
import { type Comparison, compareTexts, htmlToMarkdown, withoutAnnotations } from "../text.ts";
import { USER_AGENT } from "../dre/client.ts";

const SITE = "https://info.portaldasfinancas.gov.pt";
const BASE = `${SITE}/pt/informacao_fiscal/codigos_tributarios/`;

export interface PortalArticle {
  article: string;
  heading: string;
  text: string;
  /** Portal's "Nota:" blocks, usually transitional provisions of the amending law. */
  notes: string;
  /** Portal says the article is revoked. */
  revoked: boolean;
  url: string;
}

/**
 * Article page URLs linked from a code's index, in index order. Some index links point at the
 * pre-republication folder (e.g. /irs/ instead of /cirs_rep/); the file names are the same, so
 * every link is mapped into the code's current folder.
 */
export function parseIndex(html: string, folder: string, prefix: string): string[] {
  const urls = new Set<string>();
  const page = new RegExp(`^${prefix}\\d+[a-z]{0,2}(-\\d+)?\\.aspx$`);
  for (const a of parse(html).querySelectorAll("a[href]")) {
    const href = a.getAttribute("href")!;
    const file = href.split("/").at(-1)!.toLowerCase();
    if (href.startsWith("/pt/informacao_fiscal/codigos_tributarios/") && page.test(file)) urls.add(`${BASE}${folder}/Pages/${file}`);
  }
  return [...urls];
}

/**
 * One article page. The pages are hand-edited and their markup varies (title in span.titulos, in
 * <strong>, with or without #BODYCONTENT), so work on the rendered text: chapter/section lines,
 * then "Artigo N.º", then the heading, then the body. The number comes from the page unless the
 * caller already knows it (`article`, for pages outside the code's URL pattern).
 */
export function parseArticlePage(html: string, url: string, article?: string): PortalArticle | null {
  const doc = parse(html);
  const body = doc.querySelector('[id$="_ctl02__ControlWrapper_RichHtmlField"]') ?? doc.querySelector("#BODYCONTENT");
  if (!body) return null;
  body.querySelectorAll("#Layer1, #Layer2").forEach((n) => n.remove()); // previous/next arrows
  // Drop the trailing history panels ("[+ info] Redações anteriores…", "Versão até:", "Artigo alterado
  // por…", "Contém as alterações seguintes:"), sometimes inside a table row; DRE has that history.
  const all = htmlToMarkdown(body.innerHTML).split("\n");
  const panel = all.findIndex((l) => /^[*\s|]*(?:\[\s*\+\s*info\s*\]|Vers[ãa]o at[ée]|Reda[çc][õo]es anteriores|Cont[ée]m as altera|Artigo alterado por)/i.test(l));
  const lines = panel < 0 ? all : all.slice(0, panel);
  const bare = (l: string) => l.replace(/\*\*/g, "").trim();

  // CIVA's lists page has no article title and continues with annexes A–G and other regimes.
  if (article === LISTS) {
    const end = lines.findIndex((l) => /^[*\s|]*ANEXO\b/.test(l));
    // Its notes ("Produção de efeitos", "Disposições complementares") sit between list items and are
    // numbered like them, so there is no telling where one ends: keep them inline.
    const text = (end < 0 ? lines : lines.slice(0, end)).join("\n").trim();
    return { article: LISTS, heading: "Listas I e II", text, notes: "", revoked: false, url };
  }
  const at = lines.findIndex((l) => parseArticleTitle(bare(l)));
  if (at < 0) return null;
  const h = lines.findIndex((l, i) => i > at && bare(l));
  if (h < 0) return null;
  const id = article ?? parseArticleTitle(bare(lines[at]))!.article;
  // A revoked article's page may have the revocation where the heading would be.
  if (/^\(?\s*revogad[oa]\b/i.test(bare(lines[h]))) return withNotes(id, "", lines.slice(h), url);
  return withNotes(id, bare(lines[h]), lines.slice(h + 1), url);
}

/**
 * Compare DRE's text with a Portal article. Portal's notes may hold part of the body (a mid-article
 * "Nota" pushes what follows into the notes), so every DRE number must appear in Portal's text or
 * notes, and every number in Portal's text must appear in DRE; numbers only in the notes are expected.
 */
export function comparePortal(dre: string, portal: Pick<PortalArticle, "text" | "notes">): Comparison {
  const d = withoutAnnotations(dre), body = withoutAnnotations(portal.text);
  const withNotesCmp = compareTexts(d, `${body}\n${withoutAnnotations(portal.notes)}`);
  const bodyCmp = compareTexts(d, body);
  const onlyInA = withNotesCmp.onlyInA, onlyInB = bodyCmp.onlyInB;
  const similarity = Math.max(withNotesCmp.similarity, bodyCmp.similarity);
  return { agree: !onlyInA.length && !onlyInB.length && similarity >= 0.9, onlyInA, onlyInB, similarity };
}

/** Split an article's body from Portal's notes, and tell whether Portal shows it as revoked. */
function withNotes(article: string, heading: string, rest: string[], url: string): PortalArticle {
  // Notes ("Nota:", "*Norma transitória:", "(**)- Produção de efeitos") come after the body.
  const n = rest.findIndex((l) => /^[\s*()-]*(?:Nota\b|Norma transit[óo]ria|Produ[çc][ãa]o de efeitos)/i.test(l));
  const text = (n < 0 ? rest : rest.slice(0, n)).join("\n").trim();
  // Keep real notes (transitional provisions); drop the "see the pre-2015 wording here" link note.
  const notes = n < 0 ? "" : rest.slice(n).join("\n").split(/\n(?=[\s*()-]*(?:Nota\b|Norma transit|Produ[çc][ãa]o de efeitos))/i)
    .filter((note) => !/consulte aqui o mesmo artigo/i.test(note)).join("\n").trim();
  const revoked = /^\(?\s*revogad[oa]\b/i.test(text) && !/^\s*\d+\s*-/m.test(withoutAnnotations(text));
  return { article, heading, text, notes, revoked, url };
}

export async function scrapeCode(code: CodeSource, opts: { fetch?: typeof fetch; minInterval?: number; concurrency?: number; log?: (m: string) => void } = {}): Promise<PortalArticle[]> {
  if (!code.portal) return [];
  const { folder, index, prefix } = code.portal;
  const f = opts.fetch ?? fetch, gap = opts.minInterval ?? 550, log = opts.log ?? console.error;
  // The server takes seconds per page: let a few requests overlap, but never start more than one per `gap` ms.
  let nextStart = 0;
  const get = async (url: string): Promise<string | null> => {
    const start = Math.max(Date.now(), nextStart);
    nextStart = start + gap;
    await new Promise((r) => setTimeout(r, start - Date.now()));
    const res = await f(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(60_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.text();
  };
  const extra = Object.entries(code.portal.extraPages ?? {}).map(([article, file]) => ({ article, url: `${BASE}${folder}/Pages/${file}` }));
  const indexed = parseIndex((await get(`${BASE}${folder}/Pages/${index}`)) ?? "", folder, prefix);
  if (!indexed.length) throw new Error(`${code.id}: no article links on the Portal index`);
  // Extra pages first, so they win over a same-numbered page from the index.
  const urls = [...extra, ...indexed.filter((u) => !extra.some((e) => e.url === u)).map((url) => ({ article: undefined, url }))];
  log(`${code.id}: ${urls.length} Portal pages`);

  const pages: (PortalArticle | null)[] = new Array(urls.length);
  let i = 0;
  const worker = async () => {
    while (i < urls.length) {
      const n = i++;
      const { article, url } = urls[n];
      const html = await get(url);
      pages[n] = html === null ? null : parseArticlePage(html, url, article);
      if (!pages[n]) log(`  ${html === null ? "404" : "no article"} on ${url}`);
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 3 }, worker));

  const out = new Map<string, PortalArticle>();
  for (const a of pages) {
    if (!a) continue;
    if (out.has(a.article)) log(`  article ${a.article} again on ${a.url}; keeping ${out.get(a.article)!.url}`);
    else out.set(a.article, a);
  }
  return [...out.values()];
}
