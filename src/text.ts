// HTML fragments from DRE and Portal das Finanças → markdown. Legal text is mostly plain
// paragraphs; the part that matters is keeping tables (tax brackets) readable.
import { parse, NodeType, type HTMLElement, type Node } from "node-html-parser";

const BLOCK = new Set(["p", "div", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "section", "blockquote"]);

export function htmlToMarkdown(html: string): string {
  const root = parse(html.replace(/\r\n?/g, "\n"), { blockTextElements: { script: false, style: false } });
  return tidy(render(root));
}

function render(node: Node): string {
  if (node.nodeType === NodeType.TEXT_NODE) return (node as any).text; // .text decodes entities
  if (node.nodeType !== NodeType.ELEMENT_NODE) return "";
  const el = node as HTMLElement;
  const tag = el.rawTagName?.toLowerCase();
  if (tag === "script" || tag === "style") return "";
  if (tag === "br") return "\n";
  if (tag === "table") return "\n\n" + table(el) + "\n\n";
  const inner = el.childNodes.map(render).join("");
  if (tag === "li") return "\n- " + inner.trim() + "\n";
  if (tag === "strong" || tag === "b") {
    // Keep surrounding whitespace (often a <br>) outside the markers.
    const [, lead, core, trail] = inner.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    return core ? `${lead}**${core}**${trail}` : inner;
  }
  if (BLOCK.has(tag)) return "\n" + inner + "\n";
  return inner;
}

/** Render a table to GFM, expanding rowspan/colspan so cells line up with their columns. */
function table(el: HTMLElement): string {
  const rows = el.querySelectorAll("tr").filter((tr) => tr.closest("table") === el);
  const cellsOf = (tr: HTMLElement) =>
    tr.childNodes.filter((n) => (n as HTMLElement).rawTagName?.match(/^t[dh]$/i)) as HTMLElement[];
  // SharePoint pages wrap the whole article in a layout table (one column, or holding the data
  // table): render its cells as plain blocks.
  if (el.querySelector("table") || rows.every((tr) => cellsOf(tr).length <= 1)) {
    return rows.flatMap(cellsOf).map((cell) => cell.childNodes.map(render).join("")).join("\n\n");
  }
  const grid: string[][] = [];
  rows.forEach((tr, r) => {
    grid[r] ??= [];
    let c = 0;
    for (const cell of cellsOf(tr)) {
      while (grid[r][c] !== undefined) c++;
      const text = tidy(cell.childNodes.map(render).join(" ")).replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|");
      const rs = Number(cell.getAttribute("rowspan") ?? 1), cs = Number(cell.getAttribute("colspan") ?? 1);
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) {
        (grid[r + i] ??= [])[c + j] = i === 0 && j === 0 ? text : "";
      }
      c += cs;
    }
  });
  const width = Math.max(0, ...grid.map((row) => row.length));
  if (!width) return "";
  const padded = grid.map((row) => Array.from({ length: width }, (_, i) => row[i] ?? ""));
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [line(padded[0]), line(padded[0].map(() => "---")), ...padded.slice(1).map(line)].join("\n");
}

function tidy(s: string): string {
  return s
    .replace(/[\u00a0\u200b]/g, (ch) => (ch === "\u00a0" ? " " : ""))
    .split("\n")
    .map((l) => (l.startsWith("|") ? l.trim() : l.replace(/[ \t]+/g, " ").trim()))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const MONTH = "janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro";
// "(Redação da Lei n.º 75-B/2020, de 31 de dezembro)", "(Revogação pelo artº 3º, alinea c) do Decreto-Lei n.º 57/2024, de 10 de setembro)",
// "(rectificado pela Declaração de Rectificação n.º 44-A/2008, de 13/08)":
// a provenance note, possibly with nested parentheses or a line break, ending at the diploma's date.
const PROVENANCE = new RegExp(
  `\\(\\s*(?:\\*\\)\\s*)?(?:Rec?tificad[oa]|Declara[çc][ãa]o de Rec?tifica[çc][ãa]o|Reda(?:c?ç|c)[ãa]o|Aditad[oa]|Artigo aditado|N\\.º aditado|Al[ií]nea aditada|Revoga[çc][ãa]o|Revogad[oa] pel|Anterior|Ep[ií]grafe|Numera[çc][ãa]o|segundo o|Nos termos)` +
    `[\\s\\S]{0,250}?(?:\\d{4}|\\d{1,2}/\\d{1,2}|${MONTH})\\s*\\)`, "gi");
// Portal's hand-typed variants that lose the opening paren: "(*)(anterior nº7)-Redação do Decreto-Lei n.º 97/2026, de 20 de maio)",
// "*Aditado pela Lei n.º 83-C/2013, de 31 de dezembro)". "Aditado" only with the asterisk: unmarked, it may be body text.
const LOOSE_PROVENANCE = new RegExp(
  `(?:\\(\\*+\\)\\s*)?(?:\\(anterior n\\.?º\\s*\\d+\\)\\s*)?(?:-?\\s*Reda(?:c?ç|c)[ãa]o d[ao]|\\*\\s*Aditad[oa] pel[oa]) [\\s\\S]{0,200}?(?:\\d{4}|\\d{1,2}/\\d{1,2}|${MONTH})\\s*\\)`, "gi");
// Portal's abbreviation in the Tabela Geral do Selo: "Red.Lei nº 12-A/2010, de 30/06)", sometimes without either paren;
// also "(Red.Decl.Rectificação nº 4/2004, de 9 de Janeiro)".
const ABBREVIATED_PROVENANCE = new RegExp(
  String.raw`\(?\s*Red\.\s*(?:da\s+)?(?:Lei|Decl?\.?\s*Re?c?tifica[çc][ãa]o) n\.?º\s*[\d\w-]+\/\d{4},? de \d{1,2}(?:\/\d{1,2}(?:\/\d{2,4})?| de (?:${MONTH}))\s*\)?`, "gi");
// A whole line of provenance with no parentheses, possibly bold or led by "-", "*" or "(*)": "**(*) Artigo aditado pela** **Lei n.º 7-A/2016
// de 30 de março**", " - Artigo aditado pela Lei n.º 24-D/2022, de 30/12", "* Epígrafe alterada pelo Decreto-Lei n.º 41/2016, de 1 de agosto".
const PROVENANCE_LINE = /^[\s*\-–]*(?:\(\*+\)[\s\-–]*)?(?:Artigo aditado|Aditad[oa]s?|Renumerad[oa]|Reda[çc][ãa]o dada|Ep[ií]grafe alterada)\s*pel[oa]\**(?:\s|(?=Decreto|Lei))[^\n]{0,200}$/gim;
// Bracketed provenance, on its own line or after the text: "[ - Aditado pela Lei n.º 66-B/2012 de 31 de dezembro]",
// "[Anterior alínea h) - Redação da Lei n.º 22/2017, de 23 de maio]".
const BRACKETED_PROVENANCE = /\[\s*(?:\(\*+\)\s*)?-?\s*(?:Anterior [^\]]{0,40}?-\s*)?(?:Aditad[oa]|Reda[çc][ãa]o|Revogad[oa]|Revoga[çc][ãa]o)[^\]]{0,200}?(?:Lei|Decreto|Declara)[^\]]{0,120}\]/gi;
// Any other parenthetical citing a diploma or article.
const CITATION = /\([^()]{0,250}?(?:Lei|Decreto|D\.\s?L\.|Portaria|Despacho|art\.?º)[^()]{0,250}\)/gi;

/**
 * Drop provenance notes and parenthetical citations. Portal das Finanças annotates paragraphs with
 * their provenance in many phrasings; DRE doesn't. Apply to both texts before comparing so neither
 * side's citations cause a false mismatch.
 */
export function withoutAnnotations(s: string): string {
  // "(*)" footnote markers come first: Portal writes "(*)Redação do Decreto-Lei …)" with only one paren.
  return s.replace(PROVENANCE, "").replace(LOOSE_PROVENANCE, "").replace(ABBREVIATED_PROVENANCE, "").replace(PROVENANCE_LINE, "").replace(BRACKETED_PROVENANCE, "").replace(/\(\*+\)|\(\)/g, "").replace(CITATION, "");
}

// A paragraph or alínea that is only a revocation placeholder: "19 - Revogado.", "6 - (Revogado.)", "4 – (Revogado)",
// "12 -\n(Revogado.).", "i) [Revogada];", or a bare "18 -" whose revocation note was stripped. Portal keeps placeholders
// DRE drops, and the other way round. A bare number counts only when what follows is another number or the end
// (stray punctuation from a stripped note aside): Portal often puts a paragraph's number on its own line, above its text.
const LABEL = String.raw`[ \t]*(?:\d+(?:\.º)?(?:-[A-Z])?\*?[ \t]*[-–—]|[a-z]{1,2}\))`;
const REVOKED = String.raw`[(\[]?[ \t]*revogad[oa]s?[ \t]*\.?[ \t]*[)\]]?[ \t]*[.;]*`;
const PLACEHOLDER = new RegExp(
  String.raw`^${LABEL}\s*${REVOKED}[ \t]*$|^${LABEL}[ \t]*\.[ \t]*$|^${LABEL}[ \t]*$(?=[\s.\-–—]*(?:^${LABEL}|(?![\s\S])))`, "gim");

export function withoutPlaceholders(s: string): string {
  return s.replace(PLACEHOLDER, "");
}

export interface Comparison {
  agree: boolean;
  /** Numbers (amounts, rates, article refs) present in one text and not the other. */
  onlyInA: string[];
  onlyInB: string[];
  /** Jaccard similarity of the word sets, 0–1. */
  similarity: number;
}

/**
 * Compare the same article from two sources. Formatting, dashes and "(euro)"/"(euros)" differ
 * between DRE and Portal; what matters for tax law is the numbers, so those must match exactly
 * and the words only closely.
 */
export function compareTexts(a: string, b: string): Comparison {
  const na = numbers(a), nb = numbers(b);
  const onlyInA = minus(na, nb), onlyInB = minus(nb, na);
  const wa = new Set(words(a)), wb = new Set(words(b));
  const common = [...wa].filter((w) => wb.has(w)).length;
  const similarity = common / (wa.size + wb.size - common || 1);
  return { agree: !onlyInA.length && !onlyInB.length && similarity >= 0.9, onlyInA, onlyInB, similarity };
}

const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// "8 342" and "8342" are the same amount.
const numbers = (s: string) => plain(s).replace(/(\d) (?=\d{3}\b)/g, "$1").match(/\d+(?:[.,]\d+)*/g) ?? [];
// Bodies Portal still calls by their former names, and the spelling before the 1990 agreement ("acção", "excepção",
// "directo"): both texts lose the consonants it dropped, wherever they are.
const words = (s: string) => plain(s)
  .replace(/direc?[cç]ao[\s-]+geral\s+dos\s+impostos/g, "autoridade tributaria e aduaneira")
  .replace(/direc?tor[\s-]+geral\s+dos\s+impostos/g, "diretor geral da autoridade tributaria e aduaneira")
  .replace(/ministro\s+das\s+financas/g, "membro do governo responsavel pela area das financas")
  .replace(/[cp](?=[ct])/g, "")
  .match(/[a-z]{3,}/g) ?? [];

function minus(a: string[], b: string[]): string[] {
  const left = [...b];
  return a.filter((x) => {
    const i = left.indexOf(x);
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
}
