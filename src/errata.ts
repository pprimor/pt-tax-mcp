// Errors in DRE's consolidated text, checked against the amending law itself. DRE's consolidation is the
// authoritative one this server serves, but it isn't infallible: when it is provably wrong, get_article says so
// and shows Portal das Finanças' text, instead of the generic "one of the two may be out of date".
// Each entry is tied to the DRE version it describes and to the faulty text in it: DRE also corrects a version in
// place, keeping its id (CIVA 1.º and 18.º, December 2026). When either is gone, the ingester reports the entry as
// stale: check whether DRE fixed the error, then update or delete the entry.
import { parseAmendment, parseArticleTitle } from "./dre/parse.ts";
import type { Store, Version } from "./store/query.ts";

export interface Erratum {
  code: string;
  article: string;
  /** DRE FragmentoVersao.Id of the faulty version */
  dreVersion: string;
  /** Ids of earlier versions with the same error */
  olderVersions?: string[];
  /** The faulty text, one pattern for each separate error, matched in every version named. The error is reported while any is left. */
  faulty: RegExp[];
  /** What is wrong in DRE's text */
  issue: string;
  /** How we know, citing the amending law */
  evidence: string;
  /** Portal's current wording holds from this date, later than the start of DRE's version: for an earlier date it isn't the answer. */
  portalFrom?: string;
}

export const ERRATA: Erratum[] = [
  {
    code: "EBF",
    article: "59-D",
    dreVersion: "836602135",
    olderVersions: ["114472400", "117596127"],
    faulty: [/são consideradas em 130 %/],
    issue: "DRE's consolidation has n.º 12 in its original wording (130 %): it misses the amendment that raised it to 140 % and widened the expenses covered, from 2018-01-01.",
    evidence: "Lei n.º 110/2017, art. 2.º, gave n.º 12 its current wording; the later amendments (Leis n.os 114/2017, 71/2018 and 82/2023) leave n.º 12 unchanged (\"12 - [...]\").",
  },
  {
    code: "CIRC",
    article: "9",
    dreVersion: "1179968175",
    faulty: [
      /através do Instituto de Gestão da Tesouraria e do Crédito Público/,
      /artigos 115\.º e 126\.º da Lei n\.º 32\/2002/,
      /administrados pelas instituições de segurança social\./,
    ],
    portalFrom: "2024-01-01",
    issue: "DRE's consolidation still has the 2014 wording and misses three amendments. " +
      "From 2016-03-31, n.º 4 reads: \"O Estado, atuando através da Agência de Gestão da Tesouraria e da Dívida Pública - IGCP, E. P. E., está isento de IRC no que respeita a rendimentos de capitais decorrentes de operações de swap, operações cambiais a prazo e operações de reporte de valores mobiliários, tal como são definidos para efeitos de IRS.\" " +
      "From 2020-01-01, n.º 1, alínea c) reads: \"As instituições de segurança social e previdência a que se referem os artigos 94.º e 106.º da Lei n.º 4/2007, de 16 de janeiro;\" and alínea d): \"Os fundos de capitalização e os rendimentos de capitais administrados pelas instituições de segurança social e de previdência a que se referem os artigos 94.º e 106.º da Lei n.º 4/2007, de 16 de janeiro.\" " +
      "From 2024-01-01, alínea d) ends: \"[...] de 16 de janeiro, incluindo os juros decorrentes da remuneração de dívida pública pagos a estas entidades.\"",
    evidence: "The wordings are those of Lei n.º 7-A/2016, art. 133.º (n.º 4), Decreto-Lei n.º 163/2019, art. 2.º (alíneas c) and d)), and Lei n.º 82/2023, art. 237.º (alínea d)). " +
      "DRE applied the 2019 one to art. 9.º of Lei n.º 2/2014, the law that republished the code, instead of the code's own art. 9.º.",
  },
  {
    code: "CIRC",
    article: "10",
    dreVersion: "105706483",
    faulty: [
      /a\) As pessoas coletivas de utilidade pública administrativa;/,
      /c\) As pessoas coletivas de mera utilidade pública/,
      /que justificaram o respetivo reconhecimento da qualidade de utilidade pública/,
    ],
    portalFrom: "2021-07-01",
    issue: "DRE's consolidation misses an amendment: from 2021-07-01, n.º 1, alínea a) is revoked; alínea c) reads: \"As pessoas coletivas com estatuto de utilidade pública que prossigam, exclusiva ou predominantemente, fins científicos ou culturais, de caridade, assistência, beneficência, solidariedade social, defesa do meio ambiente e interprofissionalismo agroalimentar.\"; " +
      "and n.º 3, alínea a) reads: \"Exercício efetivo, a título exclusivo ou predominante, de atividades dirigidas à prossecução dos fins que justificaram a isenção;\" Until then DRE's text is right.",
    evidence: "Lei n.º 36/2021, art. 12.º, gave the article that wording; it entered into force on 2021-07-01 (art. 20.º).",
  },
  {
    code: "CIRC",
    article: "51",
    dreVersion: "836144694",
    faulty: [/aos rendimentos das seguintes sociedades:\s*7 -/],
    issue: "DRE's consolidation cuts the list at the end of n.º 6: \"a) Sociedades de desenvolvimento regional; b) Sociedades de investimento; c) Sociedades financeiras de corretagem.\"",
    evidence: "Lei n.º 82-A/2023, which gave n.º 6 its current wording (art. 3.º), leaves its alíneas unchanged (\"a) [...] b) [...] c) [...]\"); DRE's earlier versions have them.",
  },
  {
    code: "CIRC",
    article: "53",
    dreVersion: "206093054",
    olderVersions: ["66267079", "105704805"],
    faulty: [/2 - Os prejuízos fiscais apurados/],
    issue: "In n.º 2, since 2015-01-05, DRE's consolidation has alínea a) in the place of the opening words, \"Para efeitos de determinação do rendimento global:\", in the wording of Lei n.º 82-C/2014 (\"doze períodos de tributação\"). The later wordings of alínea a) were added below without removing it, so its limit of twelve periods seems to still apply.",
    evidence: "Lei n.º 82-C/2014, art. 2.º, leaves the opening words unchanged (\"2 - ...:\") and amends alíneas a) and b); Lei n.º 7-A/2016, art. 133.º, amends both again (five periods), and Lei n.º 24-D/2022, art. 227.º, removes the limit from alínea a).",
  },
  {
    code: "CIRC",
    article: "60",
    dreVersion: "64210701",
    faulty: [/2 - A notificação a que se refere o número anterior/],
    portalFrom: "2023-01-01",
    issue: "DRE's consolidation has n.º 2 in force; it is revoked from 2023-01-01. Until then DRE's text is right.",
    evidence: "Lei n.º 24-D/2022, art. 281.º, revokes \"o n.º 2 do artigo 60.º [...] do Código do IRC\"; it entered into force on 2023-01-01.",
  },
];

/** The known error in a version, if its text still has it. */
export function erratumFor(code: string, article: string, v: Pick<Version, "id" | "text">, errata = ERRATA): Erratum | undefined {
  return errata.find((e) => e.code === code && e.article === article &&
    (e.dreVersion === v.id || e.olderVersions?.includes(v.id)) && e.faulty.some((f) => f.test(v.text)));
}

/** Errata that no longer describe DRE's text: the version isn't the current one, an older version is gone, or any
 *  of the faulty text was corrected in place. Codes the snapshot doesn't have are skipped. */
export function staleErrata(store: Store, errata = ERRATA): Erratum[] {
  const codes = new Set((store.codes() as { id: string }[]).map((c) => c.id));
  return errata.filter((e) => {
    if (!codes.has(e.code)) return false;
    const history = store.history(e.code, e.article);
    const stillFaulty = (v?: Version) => !!v && e.faulty.every((f) => f.test(v.text));
    return !stillFaulty(history.find((v) => v.in_force_to === null && v.id === e.dreVersion)) ||
      !!e.olderVersions?.some((id) => !stillFaulty(history.find((v) => v.id === id)));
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

/** An amendment DRE applied to a version's text without recording it, so that the version seems to start with an earlier one. */
export interface Unrecorded {
  code: string;
  article: string;
  /** DRE FragmentoVersao.Id of the version that has the amendment's text */
  dreVersion: string;
  diploma: string;
  published: string;
  inForce: string;
  /** The amendment as DRE would write it */
  amendment: string;
  /** What DRE has instead, and how we know, citing the amending law */
  evidence: string;
  /** What to know about the text shown for the time before the amendment, once corrected */
  shown?: string;
}

export const UNRECORDED: Unrecorded[] = [
  {
    code: "CIRC",
    article: "87",
    dreVersion: "65967685",
    diploma: "Lei n.º 82-B/2014",
    published: "2014-12-31",
    inForce: "2015-01-01",
    amendment: 'Alterado pelo/a Artigo 192.º do/a [L]<a href="/dr/detalhe/lei/82-b-2014-66016527">Lei n.º 82-B/2014  - Diário da República n.º 252/2014, 1º Suplemento, Série I de 2014-12-31</a>[/L], em vigor a partir de 2015-01-01',
    evidence: "DRE shows the rate of 21 % from 2014-01-21, with Declaração de Retificação n.º 18/2014, but that only reworded n.º 3 (\"regras europeias aplicáveis em matéria de auxílios de minimis\"). " +
      "Lei n.º 2/2014 set the rate at 23 % for 2014; Lei n.º 82-B/2014, art. 192.º, lowered it to 21 % from 2015-01-01.",
    shown: "The text shown for 2014 is the one before the rectification.",
  },
];

/** Date each such version by the amendment DRE left out, in place, and add it to the article's amendment lists. Returns those applied: none if DRE now records it. */
export function addUnrecorded(data: any, root: string, missing: Unrecorded[]): Unrecorded[] {
  const applied = new Set<Unrecorded>();
  if (!missing.length) return [];
  for (const { ConsolidacaoFragmento: c, FragmentoVersao: v, AlteracoesList: list } of data.LegConsBase.List) {
    if (!c.FullName?.startsWith(root + " > ") || !list?.List?.length) continue;
    const m = missing.find((m) => m.article === parseArticleTitle(v.Tituo ?? "")?.article);
    if (!m || list.List.some((raw: string) => parseAmendment(raw)?.diploma === m.diploma)) continue;
    list.List.push(m.amendment);
    if (String(v.Id) !== m.dreVersion) continue;
    applied.add(m);
    c.AssociacaoDescription = m.amendment;
    v.DataEntradaVigor = `${m.inForce}T00:00:00Z`;
    v.DataVersao = `${m.published}T00:00:00Z`;
  }
  return [...applied];
}
