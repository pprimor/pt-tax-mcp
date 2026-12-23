// MCP server: verbatim Portuguese tax law with provenance and honest dates. It never paraphrases.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type Store, type Version, normalizeArticle } from "./store/query.ts";
import { ERRATA, erratumFor, MISATTRIBUTED, MISDATED, UNRECORDED } from "./errata.ts";
import { comparePortal, whichIsNewer } from "./portal/scrape.ts";
import { dreUrl } from "./dre/client.ts";
import { NAMED } from "./dre/parse.ts";
import { CODES, findCode } from "./codes.ts";

const DISCLAIMER =
  "_Texto consolidado sem valor legal. Confirme no Diário da República (https://diariodarepublica.pt) antes de citar._";
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");

const text = (body: string) => ({ content: [{ type: "text" as const, text: `${body}\n\n---\n${DISCLAIMER}` }] });
const error = (body: string) => ({ content: [{ type: "text" as const, text: body }], isError: true });
const link = (title: string | null, path: string | null) => (title ? (path ? `[${title}](${dreUrl(path)})` : title) : "texto base");
const range = (v: Pick<Version, "in_force_from" | "in_force_to" | "in_force_unknown">) =>
  `${v.in_force_from}${v.in_force_unknown ? " (data de publicação)" : ""} → ${v.in_force_to ?? "hoje"}`;
const LONG = 8_000; // characters of Portal text shown inline when it differs from DRE
const articleLabel = (a: string) => NAMED[a]?.label ?? `Artigo ${a.replace(/-/, ".º-").replace(/^(\d+)$/, "$1.º")}`;
/** " — heading", unless the heading only repeats the label (the Tabela Geral's does). */
const headed = (a: string, heading: string | null) => (heading && heading !== articleLabel(a) ? ` — ${heading}` : "");

export function createServer(store: Store, version: string): McpServer {
  const server = new McpServer({ name: "pt-tax-mcp", version });
  const codeArg = z.string().describe('Code id: "CIRS" (IRS), "CIRC" (IRC), "CIVA" (IVA), "RITI" (IVA on intra-EU transactions), "CIS" (Imposto do Selo), "EBF" (tax benefits: Estatuto dos Benefícios Fiscais)');

  server.registerTool("list_codes", {
    title: "List tax codes",
    description: "Codes available, with their sources and when the snapshot was built.",
    inputSchema: {},
  }, async () => {
    const rows = store.codes() as any[];
    const ias = store.ias();
    return text([
      `Snapshot built ${store.builtAt() ?? "?"}.`,
      "",
      ...rows.map((c) => `- **${c.id}** — ${c.name}: ${c.articles} articles; DRE consolidation of ${c.consolidated_on} (${c.dre_url})`),
      ...(ias.length ? [`- **IAS** — indexante dos apoios sociais, ${ias.map((r) => r.year).join(", ")}: use get_ias`] : []),
    ].join("\n"));
  });

  server.registerTool("get_article", {
    title: "Get article",
    description:
      "Verbatim text of an article as in force on a date (default today), with the amending law and its in-force interval. " +
      'For the IVA rate of a specific good or service, read CIVA "LISTAS" (Listas I e II) and CIVA art. 18.º, which sets the rate of each list and the regional rates. ' +
      'For a stamp duty (Imposto do Selo) rate, read CIS "TGIS" (Tabela Geral do Imposto do Selo, one text with every verba); CIS art. 22.º says where the rates are. ' +
      "For tax benefits (exemptions, deductions, reduced rates for funds, donations, urban rehabilitation), also check the EBF: the codes themselves don't list them all. " +
      "Also lists other versions that took effect in the same calendar year: amendments to tax rules often apply to the whole " +
      "tax year even when they enter into force mid-year, so check the amending law when one is listed.",
    inputSchema: {
      code: codeArg,
      article: z.string().describe('Article number, e.g. "68", "78-H", "Artigo 2.º-A"; "LISTAS" for CIVA Listas I e II; "TGIS" for the CIS Tabela Geral'),
      as_of: DATE.optional().describe("Date the text must be in force on (YYYY-MM-DD). Default: today."),
    },
  }, async ({ code, article, as_of }) => {
    const c = code.toUpperCase(), a = normalizeArticle(article);
    const r = store.article(c, a, as_of);
    if (!r) return error(`No article ${a} in ${c}. Try table_of_contents or search.`);
    const asOf = as_of ?? new Date().toISOString().slice(0, 10);
    if (!r.inForce) {
      const dre = findCode(c)?.dre;
      const why = dre?.named?.find((n) => n.article === a && n.from && asOf < n.from)?.note ??
        (dre?.since && asOf < dre.since.inForce ? dre.since.note : undefined);
      return error(`${c} ${articleLabel(a)} has no version in force on ${asOf}. Earliest version available starts ${r.earliest}.` + (why ? ` ${why}` : ""));
    }
    const v = r.inForce;
    const out = [
      `# ${c} — ${articleLabel(a)}${headed(a, v.heading)}`,
      `${v.path}`,
      "",
      `**Em vigor:** ${range(v)} · **Redação:** ${link(v.changed_by, v.changed_by_url)} (publicado ${v.published})` +
        (v.effects_from ? ` · **Produz efeitos:** ${v.effects_from}` : ""),
      v.revoked ? `\n**Revogado** por ${link(v.changed_by, v.changed_by_url)} a partir de ${v.in_force_from}. DRE keeps the last wording before the revocation; it is shown below for reference only.` : "",
      "",
      v.text,
    ];
    out.push(...misdatedNotes(c, a, [v]), ...misattributedNotes(c, a), ...unrecordedNotes(c, a, [v]));
    if (v.in_force_unknown) {
      out.push("", `> ⚠ DRE gives no entry-into-force date for ${link(v.changed_by, v.changed_by_url)}; ` +
        `the start date shown is its publication date. Check the law's own entry-into-force article. ` +
        `If it fixes no date, Lei n.º 74/98, art. 2.º n.º 2 puts entry into force on the 5th day after publication.`);
    }
    if (v.incomplete) {
      out.push("", `> ⚠ DRE omits part of this text ("ver documento original"), usually a table. ` +
        `See the amending diploma: ${link(v.changed_by, v.changed_by_url)}.`);
    }
    if (r.sameYear.length) {
      out.push("", `## Other versions in force during ${asOf.slice(0, 4)}`,
        ...r.sameYear.map((o) => `- ${range(o)}: ${link(o.changed_by, o.changed_by_url)}` + (o.effects_from ? `, produz efeitos ${o.effects_from}` : "")),
        "", "If this question is about a tax year, check whether the later amendment applies to the whole year (its transitional/entry-into-force articles). Fetch a version with `as_of`.");
    }
    if (v.in_force_to === null) out.push(...portalCheck(store, c, a, v, asOf));
    else {
      // Portal only has the current text, so there is no corrected wording to quote for a past version.
      const erratum = erratumFor(c, a, v.id);
      if (erratum) {
        out.push("", "## ⚠ Known error in DRE's consolidation", `${erratum.issue} ${erratum.evidence}`,
          "This past version has the error too. Don't quote the affected part of the text above; read its wording in the law cited.");
      }
    }
    return text(out.join("\n"));
  });

  server.registerTool("article_history", {
    title: "Article history",
    description: "Every version of an article since the base consolidation, with in-force intervals and amending laws.",
    inputSchema: { code: codeArg, article: z.string() },
  }, async ({ code, article }) => {
    const c = code.toUpperCase(), a = normalizeArticle(article);
    const versions = store.history(c, a);
    if (!versions.length) return error(`No article ${a} in ${c}.`);
    const amendments = store.amendments(c, a) as any[];
    const dre = findCode(c)?.dre;
    const note = dre?.named?.find((n) => n.article === a)?.note ?? dre?.since?.note;
    return text([
      `# ${c} — ${articleLabel(a)}${headed(a, versions.at(-1)!.heading)}`,
      "",
      "| Em vigor | Redação | Publicado | Notas |",
      "| --- | --- | --- | --- |",
      ...versions.map((v) => `| ${range(v)} | ${link(v.changed_by, v.changed_by_url)} | ${v.published} | ` +
        [v.revoked && "revogado", v.incomplete && "texto incompleto no DRE", v.effects_from && `efeitos ${v.effects_from}`].filter(Boolean).join(", ") + " |"),
      ...(note ? ["", `> ⚠ ${note}`] : []),
      ...misdatedNotes(c, a, versions),
      ...misattributedNotes(c, a),
      ...unrecordedNotes(c, a, versions),
      ...ERRATA.flatMap((e) => {
        const affected = versions.filter((v) => erratumFor(c, a, v.id) === e);
        return affected.length ? ["", `> ⚠ Known error in DRE's text of ${affected.map(range).join(", ")}: ${e.issue} ${e.evidence}`] : [];
      }),
      "",
      `## Amendments recorded by DRE (${amendments.length})`,
      ...amendments.map((m) => `- ${m.kind} por ${m.by_article ? m.by_article + " da " : ""}${link(m.diploma, m.url)} (publicado ${m.published}` +
        (m.in_force ? `, em vigor ${m.in_force}` : "") + (m.effects_from ? `, produz efeitos ${m.effects_from}` : "") + ")"),
    ].join("\n"));
  });

  server.registerTool("search", {
    title: "Search",
    description: "Full-text search (accent-insensitive) over articles in force on a date. Returns references and snippets; use get_article for the text. " +
      "To find which IVA rate applies to a good or service, search it in CIVA (e.g. 'pão', 'eletricidade'): a hit in LISTAS names the list item. " +
      "For stamp duty, search CIS (e.g. 'crédito consumo'): a hit in TGIS names the verba.",
    inputSchema: {
      query: z.string().min(2).describe("Portuguese legal terms work best, e.g. 'mais-valias habitação própria permanente'"),
      code: codeArg.optional(),
      as_of: DATE.optional(),
      limit: z.number().int().min(1).max(30).optional(),
    },
  }, async ({ query, code, as_of, limit }) => {
    const rows = store.search(query, { code: code?.toUpperCase(), asOf: as_of, limit }) as any[];
    const notes = startNotes(store, as_of, code);
    if (!rows.length) return error([`Nothing matches "${query}". Try fewer or different Portuguese terms.`, ...notes].join("\n"));
    return text([...rows.map((r) => `- **${r.code} ${articleLabel(r.article)}**${headed(r.article, r.heading)} ` +
      `(${r.path ? `${r.path}; ` : ""}em vigor ${range(r)})\n  ${r.snippet}`), ...notes].join("\n"));
  });

  server.registerTool("recent_changes", {
    title: "Recent changes",
    description: "Article versions that came into force in a date range, newest first.",
    inputSchema: { since: DATE, until: DATE.optional(), code: codeArg.optional() },
  }, async ({ since, until, code }) => {
    const rows = store.changes(since, { until, code: code?.toUpperCase() }) as any[];
    if (!rows.length) return text(`No changes in force between ${since} and ${until ?? "today"}.`);
    return text(rows.map((r) => `- ${r.in_force_from}${r.in_force_unknown ? " (data de publicação)" : ""} **${r.code} ${articleLabel(r.article)}** — ${r.heading}: ${r.revoked ? "revogado" : "nova redação"} por ${link(r.changed_by, r.changed_by_url)}`).join("\n"));
  });

  server.registerTool("get_ias", {
    title: "Indexante dos apoios sociais (IAS)",
    description: "The IAS for a year, quoted from the portaria that sets it, with its link. Many tax and social-security limits " +
      "are expressed as multiples of the IAS; multiplying is left to you. Years without their own portaria are not inferred.",
    inputSchema: { year: z.number().int().min(2000).max(2100).optional().describe("Default: the current year.") },
  }, async ({ year }) => {
    const rows = store.ias();
    const y = year ?? new Date().getFullYear();
    const table = ["| Ano | IAS (€) | Portaria |", "| --- | --- | --- |", ...rows.map((r) => `| ${r.year} | ${r.amount} | ${link(r.diploma, r.url)} |`)];
    const v = rows.find((r) => r.year === y);
    if (!v) {
      return error([`No IAS portaria for ${y} in this snapshot (portarias for ${rows.map((r) => r.year).join(", ") || "no year"}). ` +
        "A year without its own portaria may have kept the previous value or had it set by another law (e.g. the State Budget); " +
        "check the Diário da República.", "", ...table].join("\n"));
    }
    return text([
      `# IAS ${v.year}: € ${v.amount}`,
      "",
      `**Fixado por:** ${link(v.diploma, v.url)} (publicada ${v.published}) · [PDF](${v.pdf})`,
      "",
      v.article,
      ...(v.effects ? ["", v.effects] : []),
      "",
      "## All years in the snapshot",
      ...table,
    ].join("\n"));
  });

  server.registerTool("table_of_contents", {
    title: "Table of contents",
    description: "Articles of a code in force on a date, grouped by chapter/section.",
    inputSchema: { code: codeArg, as_of: DATE.optional() },
  }, async ({ code, as_of }) => {
    const rows = store.tableOfContents(code.toUpperCase(), as_of) as any[];
    const notes = startNotes(store, as_of, code);
    if (!rows.length) {
      return error(notes.length ? [`No article of ${code.toUpperCase()} available for ${as_of}.`, ...notes].join("\n") : `Unknown code ${code}. Use list_codes.`);
    }
    const out: string[] = [];
    let path = "";
    for (const r of rows) {
      if (r.path !== path) out.push("", `**${(path = r.path)}**`);
      out.push(`- ${r.article}: ${r.heading}${r.revoked ? " _(revogado)_" : ""}`);
    }
    return text([...out, ...notes].join("\n").trim());
  });

  return server;
}

/** For a date before a code's history starts: why its articles are missing. All codes in the snapshot, or just `code`. */
function startNotes(store: Store, asOf: string | undefined, code?: string): string[] {
  if (!asOf) return [];
  const present = new Set((store.codes() as { id: string }[]).map((c) => c.id));
  return CODES.filter((c) => present.has(c.id) && (!code || c.id === code.toUpperCase()) && c.dre.since && asOf < c.dre.since.inForce)
    .flatMap((c) => ["", `> ⚠ ${c.id}: most articles are missing for ${asOf}. ${c.dre.since!.note}`]);
}

/** Say which in-force dates shown were corrected, and what DRE has. */
function misdatedNotes(code: string, article: string, shown: Version[]): string[] {
  return MISDATED.filter((m) => m.code === code && m.article === article && shown.some((v) => v.changed_by === m.diploma && v.in_force_from === m.right))
    .flatMap((m) => ["", `> ⚠ DRE dates ${m.diploma}'s change to this article ${m.wrong}; the date shown here, ${m.right}, is corrected. ${m.evidence}`]);
}

/** Say which amendment DRE records on this article was left out, and why. */
function misattributedNotes(code: string, article: string): string[] {
  return MISATTRIBUTED.filter((m) => m.code === code && m.article === article)
    .flatMap((m) => ["", `> ⚠ DRE records this article as "${m.kind}" by ${m.diploma}; that is an error and is left out here. ${m.evidence}`]);
}

/** Say that a law DRE left out was added, for the version it starts and the one before it; or, in a snapshot built before that, that the dates are wrong. */
function unrecordedNotes(code: string, article: string, shown: Version[]): string[] {
  return UNRECORDED.filter((u) => u.code === code && u.article === article).flatMap((u) => {
    const says = `DRE doesn't record ${u.diploma}'s change to this article, in force from ${u.inForce}`;
    const wrong = shown.find((v) => v.id === u.dreVersion && v.in_force_from !== u.inForce);
    if (wrong) return ["", `> ⚠ ${says}: the version shown from ${wrong.in_force_from} is wrong before that date, and its text applies only from ${u.inForce}. ${u.evidence}`];
    if (!shown.some((v) => v.id === u.dreVersion || (v.in_force_to !== null && v.in_force_to < u.inForce))) return [];
    return ["", `> ⚠ ${says}; the dates shown here are corrected. ${u.evidence}${u.shown ? ` ${u.shown}` : ""}`];
  });
}

/**
 * Compare the current DRE text with Portal das Finanças and say so either way. Portal's notes
 * (usually the amending law's transitional provisions) are always shown: they are often what
 * decides which tax years a version applies to.
 */
function portalCheck(store: Store, code: string, article: string, v: Version, asOf: string): string[] {
  const p = store.portal(code, article);
  const erratum = erratumFor(code, article, v.id);
  if (!p) {
    return erratum ? ["", "## ⚠ Known error in DRE's consolidation", `${erratum.issue} ${erratum.evidence}`,
      "Don't quote the affected part of the text above; quote the wording given here for the date in question."] : [];
  }
  const read = `${p.url}, read ${p.retrieved_at.slice(0, 10)}`;
  const notes = p.notes ? ["", "## Notes from Portal das Finanças", p.notes] : [];
  if (p.revoked && !v.revoked) {
    return ["", "## ⚠ Portal das Finanças says this article is revoked",
      `DRE presents the text above as in force; AT's consolidation (${read}) says it was revoked. ` +
        "Do not rely on either without reading the revoking law.", "", p.text, ...notes];
  }
  if (p.revoked && v.revoked) return ["", `_Portal das Finanças agrees that the article is revoked (${read})._`, ...notes];
  // Before the comparison: a known error may be too small for it to notice.
  if (erratum?.portalFrom && asOf < erratum.portalFrom) {
    return ["", "## ⚠ Known error in DRE's consolidation", `${erratum.issue} ${erratum.evidence}`,
      `For ${asOf}, use the wording in force on that date as described here. Portal das Finanças only has the current text (${p.url}), which is later.`];
  }
  if (erratum) {
    return ["", "## ⚠ Known error in DRE's consolidation", `${erratum.issue} ${erratum.evidence}`,
      `Portal das Finanças has the correct text (${read}); quote it, not DRE's:`, "", p.text, ...notes];
  }
  const cmp = comparePortal(v.text, p);
  if (cmp.agree) return ["", `_Portal das Finanças agrees (${read})._`, ...notes];
  const nums = [
    cmp.onlyInA.length ? `only in DRE: ${cmp.onlyInA.join(", ")}` : "",
    cmp.onlyInB.length ? `only in Portal: ${cmp.onlyInB.join(", ")}` : "",
  ].filter(Boolean).join("; ");
  return [
    "",
    "## Portal das Finanças differs",
    `AT's consolidation (${read}) does not match DRE's text` +
      (nums ? ` (numbers ${nums})` : ` (wording, ${Math.round(cmp.similarity * 100)}% similar)`) + ". " +
      (v.incomplete ? "DRE's text is incomplete here, so Portal's may be the only readable version of the omitted part." :
        whichIsNewer({ changedBy: v.changed_by, published: v.published }, p) ??
          "One of the two may be out of date; quote both and check the amending law."),
    "",
    // A long text (CIVA's lists run to tens of thousands of characters) is linked rather than repeated.
    v.incomplete || p.text.length <= LONG ? p.text : `Portal's text is ${p.text.length} characters; read it at ${p.url}.`,
    ...notes,
  ];
}
