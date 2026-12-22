// Errors in DRE's consolidated text, checked against the amending law itself. DRE's consolidation is the
// authoritative one this server serves, but it isn't infallible: when it is provably wrong, get_article says so
// and shows Portal das Finanças' text, instead of the generic "one of the two may be out of date".
// Each entry is tied to the DRE version it describes. When DRE publishes a new version, the ingester reports
// the entry as stale: check whether DRE fixed the error, then update or delete the entry.
import { parseAmendment, parseArticleTitle } from "./dre/parse.ts";
import type { Store } from "./store/query.ts";

export interface Erratum {
  code: string;
  article: string;
  /** DRE FragmentoVersao.Id of the faulty version */
  dreVersion: string;
  /** Ids of earlier versions with the same error */
  olderVersions?: string[];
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
  {
    code: "EBF",
    article: "59-D",
    dreVersion: "836602135",
    olderVersions: ["114472400", "117596127"],
    issue: "DRE's consolidation has n.º 12 in its original wording (130 %): it misses the amendment that raised it to 140 % and widened the expenses covered, from 2018-01-01.",
    evidence: "Lei n.º 110/2017, art. 2.º, gave n.º 12 its current wording; the later amendments (Leis n.os 114/2017, 71/2018 and 82/2023) leave n.º 12 unchanged (\"12 - [...]\").",
  },
];

export function erratumFor(code: string, article: string, dreVersion: string, errata = ERRATA): Erratum | undefined {
  return errata.find((e) => e.code === code && e.article === article && (e.dreVersion === dreVersion || e.olderVersions?.includes(dreVersion)));
}

/** Errata whose DRE version is no longer the current one, or whose older versions DRE doesn't have. Codes the snapshot doesn't have are skipped. */
export function staleErrata(store: Store, errata = ERRATA): Erratum[] {
  const codes = new Set((store.codes() as { id: string }[]).map((c) => c.id));
  return errata.filter((e) => {
    if (!codes.has(e.code)) return false;
    const history = store.history(e.code, e.article);
    return !history.some((v) => v.in_force_to === null && v.id === e.dreVersion) ||
      !!e.olderVersions?.some((id) => !history.some((v) => v.id === id));
  });
}

/** An amendment DRE records with a mistyped entry-into-force date, corrected when the snapshot is built. */
export interface Misdated {
  code: string;
  article: string;
  diploma: string;
  /** DRE's date */
  wrong: string;
  right: string;
  /** How we know, citing the amending law */
  evidence: string;
}

export const MISDATED: Misdated[] = [
  {
    code: "EBF",
    article: "32",
    diploma: "Lei n.º 83-C/2013",
    wrong: "2004-01-01",
    right: "2014-01-01",
    evidence: "Lei n.º 83-C/2013 was published on 2013-12-31 and says it enters into force on 1 January 2014; its art. 210.º revokes arts. 32.º and 42.º.",
  },
  {
    code: "EBF",
    article: "42",
    diploma: "Lei n.º 83-C/2013",
    wrong: "2004-01-01",
    right: "2014-01-01",
    evidence: "Lei n.º 83-C/2013 was published on 2013-12-31 and says it enters into force on 1 January 2014; its art. 210.º revokes arts. 32.º and 42.º.",
  },
  {
    code: "EBF",
    article: "66-A",
    diploma: "Lei n.º 42/2016",
    wrong: "2011-01-01",
    right: "2017-01-01",
    evidence: "Lei n.º 42/2016 was published on 2016-12-28 and says it enters into force on 1 January 2017; its art. 227.º revokes n.º 14 of art. 66.º-A.",
  },
];

/**
 * Correct mistyped dates in a consolidation response, in place, before it is parsed: the version's own date and
 * every mention in the article's amendment list. Returns the corrections that applied.
 */
export function correctDates(data: any, root: string, fixes: Misdated[]): Misdated[] {
  const applied = new Set<Misdated>();
  if (!fixes.length) return [];
  for (const { ConsolidacaoFragmento: c, FragmentoVersao: v, AlteracoesList: list } of data.LegConsBase.List) {
    if (!c.FullName?.startsWith(root + " > ")) continue;
    const article = parseArticleTitle(v.Tituo ?? "")?.article;
    for (const fix of fixes.filter((f) => f.article === article)) {
      const correct = (raw: string) => {
        const a = parseAmendment(raw);
        if (a?.diploma !== fix.diploma || a.inForce !== fix.wrong) return raw;
        applied.add(fix);
        return raw.replace(`em vigor a partir de ${fix.wrong}`, `em vigor a partir de ${fix.right}`);
      };
      const own = c.AssociacaoDescription ?? "";
      c.AssociacaoDescription = correct(own);
      if (c.AssociacaoDescription !== own && v.DataEntradaVigor?.startsWith(fix.wrong)) {
        v.DataEntradaVigor = v.DataEntradaVigor.replace(fix.wrong, fix.right);
      }
      if (list?.List) list.List = list.List.map(correct);
    }
  }
  return [...applied];
}
