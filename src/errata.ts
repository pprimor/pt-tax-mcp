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
  {
    code: "CIRC",
    article: "9",
    dreVersion: "1179968175",
    issue: "DRE's consolidation still has the 2014 wording and misses three amendments. " +
      "From 2016-03-31, n.º 4 reads: \"O Estado, atuando através da Agência de Gestão da Tesouraria e da Dívida Pública - IGCP, E. P. E., está isento de IRC no que respeita a rendimentos de capitais decorrentes de operações de swap, operações cambiais a prazo e operações de reporte de valores mobiliários, tal como são definidos para efeitos de IRS.\" " +
      "From 2020-01-01, n.º 1, alínea c) reads: \"As instituições de segurança social e previdência a que se referem os artigos 94.º e 106.º da Lei n.º 4/2007, de 16 de janeiro;\" and alínea d): \"Os fundos de capitalização e os rendimentos de capitais administrados pelas instituições de segurança social e de previdência a que se referem os artigos 94.º e 106.º da Lei n.º 4/2007, de 16 de janeiro.\" " +
      "From 2024-01-01, alínea d) ends: \"[...] de 16 de janeiro, incluindo os juros decorrentes da remuneração de dívida pública pagos a estas entidades.\"",
    evidence: "The wordings are those of Lei n.º 7-A/2016, art. 133.º (n.º 4), Decreto-Lei n.º 163/2019, art. 2.º (alíneas c) and d)), and Lei n.º 82/2023, art. 237.º (alínea d)). " +
      "DRE applied the 2019 one to art. 9.º of Lei n.º 2/2014, the law that republished the code, instead of the code's own art. 9.º.",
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
    code: "CIRC",
    article: "92",
    diploma: "Decreto-Lei n.º 162/2014",
    wrong: "1992-11-05",
    right: "2014-11-05",
    evidence: "Decreto-Lei n.º 162/2014 was published on 2014-10-31 and fixes no date of entry into force, so it entered into force on the 5th day after publication (Lei n.º 74/98, art. 2.º n.º 2).",
  },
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

/** An amendment DRE records on an article of the code that the law never made to it. Left out when the snapshot is built. */
export interface Misattributed {
  code: string;
  article: string;
  /** DRE's word for it, e.g. "Revogado" */
  kind: string;
  diploma: string;
  /** How we know, citing the amending law */
  evidence: string;
}

export const MISATTRIBUTED: Misattributed[] = [
  {
    code: "CIRC",
    article: "9",
    kind: "Revogado",
    diploma: "Decreto-Lei n.º 162/2014",
    evidence: "Its art. 7.º revokes \"O artigo 9.º da Lei n.º 2/2014\", the law that republished the code, not art. 9.º of the code, which stayed in force.",
  },
];

/** Remove misattributed amendments from a consolidation response, in place: the version each made and every mention. Returns those found. */
export function dropMisattributed(data: any, root: string, wrong: Misattributed[]): Misattributed[] {
  const found = new Set<Misattributed>();
  if (!wrong.length) return [];
  data.LegConsBase.List = data.LegConsBase.List.filter(({ ConsolidacaoFragmento: c, FragmentoVersao: v, AlteracoesList: list }: any) => {
    if (!c.FullName?.startsWith(root + " > ")) return true;
    const article = parseArticleTitle(v.Tituo ?? "")?.article;
    const isWrong = (raw: string) => {
      const a = parseAmendment(raw);
      const w = wrong.find((w) => w.article === article && w.kind === a?.kind && w.diploma === a.diploma);
      if (w) found.add(w);
      return !!w;
    };
    if (list?.List) list.List = list.List.filter((raw: string) => !isWrong(raw));
    return !isWrong(c.AssociacaoDescription ?? "");
  });
  return [...found];
}
