// Fetch every version of a code's articles from DRE: one consolidation snapshot per publication
// date in the code's amendment history (DRE's date selector is by publication, not entry into force).
import type { CodeSource } from "../codes.ts";
import { addUnrecorded, correctDates, dropMisattributed, MISATTRIBUTED, MISDATED, UNRECORDED } from "../errata.ts";
import { type Dre, dreUrl, ServiceChanged } from "./client.ts";
import { type ArticleVersion, articlesOf, publicationDates } from "./parse.ts";

export interface IngestResult {
  info: Record<string, string>;
  versions: ArticleVersion[];
  snapshots: number;
  warnings: string[];
}

export async function ingestCode(dre: Dre, code: CodeSource, log: (m: string) => void = console.error): Promise<IngestResult> {
  const meta = await dre.consolidatedInfo(code.dre.tipo, code.dre.key);
  const legisId: string = meta.DiplomaFrag.DiplomaLegisId;
  const basePublished: string = meta.DiarioRepublica.DataPublicacao.slice(0, 10);
  const warnings: string[] = [];

  const fixes = MISDATED.filter((m) => m.code === code.id), applied = new Set<string>();
  const misattributed = MISATTRIBUTED.filter((m) => m.code === code.id), dropped = new Set<string>();
  const unrecorded = UNRECORDED.filter((u) => u.code === code.id), added = new Set<string>();
  const parse = (data: any) => {
    for (const m of dropMisattributed(data, code.dre.root, misattributed)) dropped.add(m.article);
    for (const u of addUnrecorded(data, code.dre.root, unrecorded)) added.add(u.article);
    for (const f of correctDates(data, code.dre.root, fixes)) applied.add(f.article);
    return articlesOf(data, code.dre.root, basePublished, code.dre.named);
  };
  const current = await dre.consolidated(legisId);
  const currentArticles = parse(current);
  if (currentArticles.length < 20) {
    throw new ServiceChanged(`${code.id}: only ${currentArticles.length} articles under "${code.dre.root}"`);
  }
  const versions = [...currentArticles];

  const start = code.dre.since?.published ?? basePublished;
  const dates = [start, ...publicationDates(currentArticles, start)].filter((d, i, a) => a.indexOf(d) === i);
  log(`${code.id}: ${currentArticles.length} articles, ${dates.length} snapshots to fetch (${dates[0]} → ${dates.at(-1)})`);
  for (const [i, date] of dates.entries()) {
    const snap = parse(await dre.consolidated(legisId, date));
    versions.push(...snap);
    // The snapshot at a publication date must contain at least one version published that day.
    if (date !== start && !snap.some((a) => a.published === date)) {
      warnings.push(`${code.id}: snapshot ${date} has no version published that day`);
    }
    log(`  [${i + 1}/${dates.length}] ${date}: ${snap.length} articles`);
  }
  for (const f of fixes.filter((f) => !applied.has(f.article))) {
    warnings.push(`${code.id} ${f.article}: DRE no longer misdates ${f.diploma} to ${f.wrong}, as src/errata.ts says. Check and delete the entry.`);
  }
  for (const m of misattributed.filter((m) => !dropped.has(m.article))) {
    warnings.push(`${code.id} ${m.article}: DRE no longer has the change by ${m.diploma} that src/errata.ts leaves out. Check and delete the entry.`);
  }
  for (const u of unrecorded.filter((u) => !added.has(u.article))) {
    warnings.push(`${code.id} ${u.article}: DRE now records ${u.diploma}, or no longer has version ${u.dreVersion}, unlike src/errata.ts says. Check and delete the entry.`);
  }
  if (code.dre.since) {
    // Earlier amendments may be of another article that had the number. Keep the one behind a wording that outlived them.
    // One cutoff per article, so that a later version's list still includes everything the earlier one's does.
    const cutoff = new Map<string, string>();
    for (const v of versions) {
      const from = cutoff.get(v.article) ?? start;
      cutoff.set(v.article, v.changedBy && v.changedBy.published < from ? v.changedBy.published : from);
    }
    for (const v of versions) v.history = v.history.filter((h) => h.published >= cutoff.get(v.article)!);
  }
  // Tax codes change every year; a consolidation with no change in years is probably a frozen copy.
  const lastChange = dates.at(-1)!;
  if (Date.parse(lastChange) < Date.now() - 3 * 365 * 86_400_000) {
    warnings.push(`${code.id}: last change published ${lastChange}; is this consolidation maintained?`);
  }

  return {
    info: {
      name: code.name,
      legisId,
      url: dreUrl(`/dr/legislacao-consolidada/${code.dre.tipo}/${code.dre.key}`),
      eli: meta.DiplomaFrag.ELI,
      consolidatedOn: current.DataUltimaConsolidada,
    },
    versions,
    snapshots: dates.length + 1,
    warnings,
  };
}
