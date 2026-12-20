// Fetch every version of a code's articles from DRE: one consolidation snapshot per publication
// date in the code's amendment history (DRE's date selector is by publication, not entry into force).
import type { CodeSource } from "../codes.ts";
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

  const current = await dre.consolidated(legisId);
  const currentArticles = articlesOf(current, code.dre.root, basePublished, code.dre.named);
  if (currentArticles.length < 20) {
    throw new ServiceChanged(`${code.id}: only ${currentArticles.length} articles under "${code.dre.root}"`);
  }
  const versions = [...currentArticles];

  const dates = [basePublished, ...publicationDates(currentArticles, basePublished)].filter((d, i, a) => a.indexOf(d) === i);
  log(`${code.id}: ${currentArticles.length} articles, ${dates.length} snapshots to fetch (${dates[0]} → ${dates.at(-1)})`);
  for (const [i, date] of dates.entries()) {
    const snap = articlesOf(await dre.consolidated(legisId, date), code.dre.root, basePublished, code.dre.named);
    versions.push(...snap);
    // The snapshot at a publication date must contain at least one version published that day.
    if (date !== basePublished && !snap.some((a) => a.published === date)) {
      warnings.push(`${code.id}: snapshot ${date} has no version published that day`);
    }
    log(`  [${i + 1}/${dates.length}] ${date}: ${snap.length} articles`);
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
