// Errors in DRE's consolidated text, checked against the amending law itself. DRE's consolidation is the
// authoritative one this server serves, but it isn't infallible: when it is provably wrong, get_article says so
// and shows Portal das Finanças' text, instead of the generic "one of the two may be out of date".
// Each entry is tied to the DRE version it describes. When DRE publishes a new version, the ingester reports
// the entry as stale: check whether DRE fixed the error, then update or delete the entry.
import type { Store } from "./store/query.ts";

export interface Erratum {
  code: string;
  article: string;
  /** DRE FragmentoVersao.Id of the faulty version */
  dreVersion: string;
  /** What is wrong in DRE's text */
  issue: string;
  /** How we know, citing the amending law */
  evidence: string;
}

export const ERRATA: Erratum[] = [
  {
    code: "CIVA",
    article: "18",
    dreVersion: "912253825",
    issue: "DRE's consolidation omits n.º 7 (the rate for electronic services, in the wording of Lei n.º 71/2018): it goes from n.º 6 to n.º 8.",
    evidence: "Decreto-Lei n.º 33/2025, which gave the article its current wording (art. 2.º), lists \"7 - [...]\": n.º 7 is unchanged and still in force.",
  },
  {
    code: "CIVA",
    article: "1",
    dreVersion: "141076947",
    issue: "DRE's consolidation has alínea d) ('Território terceiro') twice: the current wording (\"Estados-Membros da União Europeia\") and the earlier one (\"Estados membros da Comunidade\").",
    evidence: "Lei n.º 49/2020 replaced alínea d); DRE added the new wording without removing the old one, which earlier DRE versions show alone.",
  },
];

export function erratumFor(code: string, article: string, dreVersion: string, errata = ERRATA): Erratum | undefined {
  return errata.find((e) => e.code === code && e.article === article && e.dreVersion === dreVersion);
}

/** Errata whose DRE version is no longer the current one. Codes the snapshot doesn't have are skipped. */
export function staleErrata(store: Store, errata = ERRATA): Erratum[] {
  const codes = new Set((store.codes() as { id: string }[]).map((c) => c.id));
  return errata.filter((e) => codes.has(e.code) &&
    !store.history(e.code, e.article).some((v) => v.in_force_to === null && v.id === e.dreVersion));
}
