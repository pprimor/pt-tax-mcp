// Portal das Finanças codes: server-rendered SharePoint, one page per article. Not the official
// text, but AT's own consolidation — the cross-check for DRE, and the only source for tables DRE
// replaced with "(ver documento original)".
import { parse } from "node-html-parser";
import type { CodeSource } from "../codes.ts";
import { LISTS, TGIS, parseArticleTitle } from "../dre/parse.ts";
import { type Comparison, compareTexts, htmlToMarkdown, withoutAnnotations, withoutPlaceholders } from "../text.ts";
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
export function parseIndex(html: string, folder: string, prefix: string,
  page = new RegExp(`^${prefix}\\d+[a-z]{0,2}(-\\d+)?\\.aspx$`)): string[] {
  const urls = new Set<string>();
  for (const a of parse(html).querySelectorAll("a[href]")) {
    const href = a.getAttribute("href")!;
    const file = href.split("/").at(-1)!.toLowerCase();
    if (href.startsWith("/pt/informacao_fiscal/codigos_tributarios/") && page.test(file)) urls.add(`${BASE}${folder}/Pages/${file}`);
  }
  return [...urls];
}

/**
 * Chapter/section path of each article on a code's index, in DRE's format ("Capítulo III > Secção I").
 * The index is a two-column table: "Capítulo III" | heading, "Secção I" | heading, "Artigo 9.º" | link.
 * The spacing is hand-typed ("CapítuloVI", "<b>Capítulo</b><b>V</b>"), so labels are read loosely.
 */
export function parseIndexPaths(html: string): Map<string, string> {
  const out = new Map<string, string>();
  const levels = ["Capítulo", "Secção", "Subsecção"];
  const at: string[] = [];
  for (const row of parse(html).querySelectorAll("tr")) {
    const cell = row.querySelector("td");
    if (!cell) continue;
    const label = cell.text.replace(/&#160;|&nbsp;/g, " ").replace(/[\s\u200b-\u200d\ufeff]+/g, "");
    const level = label.match(/^(Cap[íi]tulo|Sec[çc][ãa]o|Subsec[çc][ãa]o)([IVXLC]+)$/i);
    if (level) {
      const i = levels.findIndex((l) => l.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase() ===
        level[1].normalize("NFD").replace(/\p{M}/gu, "").toLowerCase());
      at.length = i;
      at[i] = `${levels[i]} ${level[2].toUpperCase()}`;
      continue;
    }
    const t = parseArticleTitle(label.replace(/^Artigo(\d+)\.?º?(?:-?([A-Z]{1,2}))?$/, (_, n, s) => `Artigo ${n}.º${s ? `-${s}` : ""}`));
    if (t && !out.has(t.article)) out.set(t.article, at.filter(Boolean).join(" > "));
  }
  return out;
}

/**
 * Portal's Tabela Geral do Imposto do Selo: one table row per verba ("| | **17.2.1** | | text | 0,141 % | |").
 * Revoked verbas keep their old text and rate with "(Revogada pela …)"; they are cut to "N – (Revogada.)",
 * as DRE has them, and verbas under a revoked one are dropped. The "Nota" lines after the table are notes.
 */
function tgisPage(lines: string[], url: string): PortalArticle {
  const rows: { n: string; text: string; rate: string }[] = [];
  let i = 0;
  for (; i < lines.length; i++) {
    const cells = lines[i].split("|").map((c) => c.replace(/\*\*/g, "").trim());
    if (/^[\s*]*Nota\b/i.test(lines[i])) break;
    const n = cells[2];
    if (n && /^\d+(?:\.\d+)*$/.test(n)) rows.push({ n, text: cells[4] ?? "", rate: cells[5] ?? "" });
  }
  // "(Revogada pela …)", "( Revogada pela …)", "(verba 26 - Revogada pela …)"
  const revoked = new Set(rows.filter((r) => /\bRevogad[ao]s?\b/i.test(r.text)).map((r) => r.n));
  const under = (n: string) => [...revoked].some((r) => n.startsWith(r + "."));
  const text = rows.filter((r) => !under(r.n))
    .map((r) => (revoked.has(r.n) ? `${r.n} – (Revogada.)` : `${r.n} – ${r.text}${r.rate ? ` ... ${r.rate}` : ""}`)).join("\n");
  const notes = lines.slice(i).join("\n").trim();
  return { article: TGIS, heading: "Tabela Geral do Imposto do Selo", text, notes, revoked: false, url };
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
  const panel = all.findIndex((l) => /^[*\s|]*(?:\[\s*\+\s*info\s*\]|Vers[ãa]o (?:em vigor )?at[ée]|Reda[çc][õo]es anteriores|Cont[ée]m as altera|Artigo alterado por)/i.test(l));
  const lines = panel < 0 ? all : all.slice(0, panel);
  // "Artigo 63.º-A (*)", "Artigo 62.º (1)", "Artigo 24.º A*": a footnote marker on the title line, a letter after a space.
  const bare = (l: string) => l.replace(/\*\*/g, "").replace(/\s*(?:\((?:\*+|\d)\)|\*)\s*$/, "").trim()
    .replace(/^(Artigo\s+\d+\.?\s*º)\s+([A-Z]{1,2})$/, "$1-$2");

  // CIVA's lists page has no article title and continues with annexes A–G and other regimes.
  if (article === LISTS) {
    const end = lines.findIndex((l) => /^[*\s|]*ANEXO\b/.test(l));
    // Its notes ("Produção de efeitos", "Disposições complementares") sit between list items and are
    // numbered like them, so there is no telling where one ends: keep them inline.
    const text = (end < 0 ? lines : lines.slice(0, end)).join("\n").trim();
    return { article: LISTS, heading: "Listas I e II", text, notes: "", revoked: false, url };
  }
  if (article === TGIS) return tgisPage(lines, url);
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
 * Compare DRE's text with a Portal article. Portal's notes may hold part of the body (when it isn't
 * clear that the article goes on after a note in the middle of it), so every DRE number must appear in Portal's text or
 * notes, and every number in Portal's text must appear in DRE; numbers only in the notes are expected.
 */
export function comparePortal(dre: string, portal: Pick<PortalArticle, "text" | "notes">): Comparison {
  const d = withoutPlaceholders(withoutAnnotations(dre)), body = withoutPlaceholders(withoutAnnotations(portal.text));
  const withNotesCmp = compareTexts(d, `${body}\n${withoutAnnotations(portal.notes)}`);
  const bodyCmp = compareTexts(d, body);
  const onlyInA = withNotesCmp.onlyInA, onlyInB = bodyCmp.onlyInB;
  const similarity = Math.max(withNotesCmp.similarity, bodyCmp.similarity);
  return { agree: !onlyInA.length && !onlyInB.length && similarity >= 0.9, onlyInA, onlyInB, similarity };
}

// "Nota:", "*Norma transitória:", "(**)- Produção de efeitos", "**Disposição transitória**", "(*) As alterações introduzidas pela
// Lei n.º 7-A/2016 … aplicam-se às …", "(*) - Nos termos da Lei n.º 21/2021, …" (the last only with its footnote marker).
const NOTE = /^[\s*()-]*(?:Nota\b|Norma transit[óo]ria|Disposi[çc][ãa]o transit[óo]ria|Produ[çc][ãa]o de efeitos|As altera[çc][õo]es introduzidas pel[ao] [^\n]*aplicam-se)|^[\s*]*\(\*+\)[\s-]*Nos termos d/i;

/** The number or letter that starts a paragraph: "2 — …", "4(*)— …", "b) …", "b*) …". */
function label(line: string): { number?: number; letter?: string } | null {
  const number = /^[\s*]*(\d+)\s*(?:\(\*+\))?\s*[-—–]/.exec(line)?.[1];
  if (number) return { number: Number(number) };
  const letter = /^[\s*]*([a-z])\s*\**\s*\)/.exec(line)?.[1];
  return letter ? { letter } : null;
}

/**
 * Where the article goes on after a note in the middle of it, or -1. It does if the first numbered paragraph after the
 * note is the one due in the body. Those of a transitional rule start again or jump; if quoted, they are never the article's.
 */
function resumesAt(body: string[], note: string[]): number {
  const at = note.findIndex((l, i) => i > 0 && label(l));
  if (at < 0) return -1;
  const before = note.slice(0, at).join("\n");
  const count = (re: RegExp) => before.match(re)?.length ?? 0;
  if (count(/“/g) > count(/”/g) || count(/"/g) % 2) return -1;
  let number: number | undefined, letter: string | undefined;
  for (const l of body.map(label)) {
    if (l?.number) [number, letter] = [l.number, undefined];
    else if (l?.letter) letter = l.letter;
  }
  const next = label(note[at])!;
  // The alphabet of older laws has no k, w or y.
  const due = letter && [1, 2].map((n) => String.fromCharCode(letter!.charCodeAt(0) + n)).slice(0, /[jvx]/.test(letter) ? 2 : 1);
  return (next.number ? number !== undefined && next.number === number + 1 : due && due.includes(next.letter!)) ? at : -1;
}

/** Split an article's body from Portal's notes, and tell whether Portal shows it as revoked. */
function withNotes(article: string, heading: string, rest: string[], url: string): PortalArticle {
  // Notes come after the body, or in the middle of it.
  const body: string[] = [], found: string[] = [];
  while (rest.length) {
    const n = rest.findIndex((l) => NOTE.test(l));
    body.push(...(n < 0 ? rest : rest.slice(0, n)));
    if (n < 0) break;
    const next = rest.findIndex((l, i) => i > n && NOTE.test(l));
    const note = rest.slice(n, next < 0 ? undefined : next);
    const resumes = resumesAt(body, note);
    found.push((resumes < 0 ? note : note.slice(0, resumes)).join("\n"));
    rest = rest.slice(n + (resumes < 0 ? note.length : resumes));
  }
  const text = body.join("\n").trim();
  // Keep real notes (transitional provisions); drop the "see the pre-2015 wording here" link note.
  const notes = found
    .filter((note) => !/consulte aqui o mesmo artigo|^[\s*]*Nota - O CIRC foi republicado [^\n]*mantendo a reda[çc][ãa]o deste artigo\.?[\s*]*$/i.test(note)).join("\n").trim();
  // "(* Revogado pela Lei n.º 2/2014 …)"; "(O CIRC foi republicado pela Lei n.º 2/2014 - 16/01, mantendo a revogação deste artigo …)"
  const revoked = /^[*\s(]*(?:revogad[oa]\b|O CIRC foi republicado [^\n]*mantendo a revoga[çc][ãa]o deste artigo)/i.test(text) && !/^\s*\d+\s*-/m.test(withoutAnnotations(text));
  return { article, heading, text, notes, revoked, url };
}

/** A code's Portal pages, and, when the code takes its chapters from Portal (`portal.paths`), each article's path on the index. */
export async function scrapeCode(code: CodeSource, opts: { fetch?: typeof fetch; minInterval?: number; concurrency?: number; log?: (m: string) => void } = {}): Promise<{ articles: PortalArticle[]; paths: Map<string, string> | null }> {
  if (!code.portal) return { articles: [], paths: null };
  const { folder, index, prefix, pages: pageNames } = code.portal;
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
  const indexHtml = (await get(`${BASE}${folder}/Pages/${index}`)) ?? "";
  const indexed = parseIndex(indexHtml, folder, prefix, pageNames);
  const paths = code.portal.paths ? parseIndexPaths(indexHtml) : null;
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
  return { articles: [...out.values()], paths };
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
// A provenance note naming the law it comes from: "(Redação da Lei n.º 106/2017, de 4 de setembro)",
// "(Redação da Lei n.º 7-A/2016 de 30 de março)", "(rectificado pela Declaração de Rectificação n.º 44-A/2008, de 13/08)".
const CITED_AMENDMENT = new RegExp(
  String.raw`(?:Reda(?:c?ç|c)[ãa]o|Aditad[oa]|Revoga[çc][ãa]o|Revogad[oa]|Rec?tificad[oa])[^\n()]{0,60}?` +
    String.raw`((?:Lei|Decreto-Lei|D\.\s?L\.|Declara[çc][ãa]o de Rec?tifica[çc][ãa]o) n\.?º\s*[\dA-Z-]+\/(\d{4})(?:\/\d+)?),?\s*de\s*(\d{1,2})` +
    String.raw`(?:\s*de\s*(${MONTHS.join("|")})|\/(\d{1,2}))`, "gi");

/** The most recent amending law Portal das Finanças names in its provenance notes, with its date. */
export function newestCitedAmendment(text: string): { law: string; date: string } | undefined {
  let newest: { law: string; date: string } | undefined;
  for (const m of text.matchAll(CITED_AMENDMENT)) {
    const month = m[4] ? MONTHS.indexOf(m[4].toLowerCase()) + 1 : Number(m[5]);
    const date = `${m[2]}-${String(month).padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    if (!newest || date > newest.date) newest = { law: m[1].replace(/\s+/g, " "), date };
  }
  return newest;
}

// Portal catches up with an amendment within weeks. An older amendment it doesn't cite tells nothing:
// Portal doesn't annotate every paragraph with its provenance.
const PORTAL_LAG_DAYS = 180;
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/**
 * When DRE and Portal disagree, the dates may show which is behind: DRE's version comes from an amendment
 * Portal doesn't cite yet (though Portal was read after it was published, recently enough that Portal may lag),
 * or Portal cites an amendment
 * newer than DRE's version. Undefined when the dates don't tell.
 */
export function whichIsNewer(dre: { changedBy: string | null; published: string },
  portal: Pick<PortalArticle, "text" | "notes"> & { retrieved_at: string }): string | undefined {
  const cited = newestCitedAmendment(`${portal.text}\n${portal.notes}`);
  const dreLaw = dre.changedBy ?? "the base text";
  const read = portal.retrieved_at.slice(0, 10);
  if (dre.changedBy && (!cited || cited.date < dre.published) && read >= dre.published && daysBetween(dre.published, read) <= PORTAL_LAG_DAYS) {
    const portalSide = cited ? `the newest amendment Portal cites is ${cited.law} (${cited.date})` : "Portal cites no amendment";
    return `DRE's text has the wording of ${dreLaw} (published ${dre.published}); ${portalSide}, and Portal was read after ` +
      `${dreLaw} came out, so Portal has probably not caught up. Prefer DRE's text.`;
  }
  if (cited && cited.date > dre.published) {
    return `Portal cites ${cited.law} (${cited.date}), newer than DRE's version (${dreLaw}, published ${dre.published}), ` +
      `so DRE may not have consolidated it yet. Check ${cited.law}.`;
  }
  return undefined;
}
