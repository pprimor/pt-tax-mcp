// The codes this server covers and where each lives in each source.
import type { NamedFragment } from "./dre/parse.ts";

export interface CodeSource {
  id: string; // "CIRS"
  name: string;
  dre: {
    tipo: string; // URL slug of the consolidated page: /dr/legislacao-consolidada/<tipo>/<key>
    key: string;
    /** Fragment path under which the code's articles live. */
    root: string;
    /** Where the code's history starts, when DRE's earlier versions are unusable: the publication and entry into
     *  force of the text it starts from, and why, for answers about earlier dates. */
    since?: { published: string; inForce: string; note: string };
    /** Fragments outside `root` kept as named articles (CIS's Tabela Geral). */
    named?: (NamedFragment & { /** Why versions before `from` are missing, for answers about earlier dates. */ note?: string })[];
  };
  portal?: {
    /** Folder under info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/ */
    folder: string;
    index: string;
    /** Article page file prefix: irs68.aspx → "irs". */
    prefix: string;
    /** Article page file names (lowercase), when one prefix doesn't cover them. */
    pages?: RegExp;
    /** Pages outside the prefix pattern, by article id: { "53": "artigo-53-o-do-civa.aspx" }. */
    extraPages?: Record<string, string>;
    /** Take chapter/section paths from the Portal index: DRE's are wrong for this code. */
    paths?: boolean;
  };
}

export const CODES: CodeSource[] = [
  {
    id: "CIRS",
    name: "Código do Imposto sobre o Rendimento das Pessoas Singulares",
    dre: { tipo: "lei", key: "2014-70048167", root: "Diploma > Anexo" },
    portal: { folder: "cirs_rep", index: "codigo-do-irs-indice.aspx", prefix: "irs" },
  },
  {
    id: "CIRC",
    name: "Código do Imposto sobre o Rendimento das Pessoas Coletivas",
    dre: { tipo: "lei", key: "2014-64205634", root: "Diploma > Anexo" },
    portal: { folder: "CIRC_2R", index: "circ-codigo-do-irc-indice.aspx", prefix: "irc" },
  },
  {
    // Republished as annex IV of DL 102/2008; the key was found through the ELI redirect
    // data.dre.pt/eli/dec-lei/102/2008/p/cons/… → /dr/legislacao-consolidada/decreto-lei/2008-34500675.
    id: "CIVA",
    name: "Código do Imposto sobre o Valor Acrescentado",
    dre: { tipo: "decreto-lei", key: "2008-34500675", root: "Diploma > Anexo IV" },
    portal: {
      folder: "civa_rep",
      index: "codigo-do-iva-indice.aspx",
      prefix: "iva",
      extraPages: { "53": "artigo-53-o-do-civa.aspx", LISTAS: "c-iva-listas.aspx" },
    },
  },
  {
    // Consolidated under its own DL 290/92. The copy republished as annex V of DL 102/2008 (CIVA's
    // diploma) is frozen at 2008 on DRE: never use it.
    id: "RITI",
    name: "Regime do IVA nas Transações Intracomunitárias",
    dre: { tipo: "decreto-lei", key: "1992-34554675", root: "Diploma > Anexo" },
  },
  {
    // ELI lei/150/1999 redirects to /dr/legislacao-consolidada/lei/1999-34540175. See spike/FINDINGS.md.
    id: "CIS",
    name: "Código do Imposto do Selo",
    dre: {
      tipo: "lei",
      key: "1999-34540175",
      root: "Diploma > Anexo I",
      // DRE carries the Tabela Geral in two annexes whose histories split in 2017: each misses the other's
      // amendments until Lei 24-D/2022, after which Anexo II is complete. Anexo III is never used.
      named: [{
        article: "TGIS",
        fragment: "Diploma > Anexo II",
        from: "2023-01-01",
        note: "DRE's consolidation of the Tabela Geral is unreliable before Lei n.º 24-D/2022 (in force 2023-01-01): " +
          "between 2017 and 2022 it splits the table's amendments across two annexes, each incomplete. " +
          "For an earlier date, read the Tabela Geral as amended by that year's State Budget law in the Diário da República.",
      }],
    },
    // DRE files CIS articles under its 1999 chapters, before the 2003 renumbering; Portal's index has the current ones.
    portal: { folder: "selo", index: "codigo-do-imposto-do-selo-indice.aspx", prefix: "selo", extraPages: { TGIS: "ccod-selo-tabgiselo.aspx" }, paths: true },
  },
  {
    // ELI dec-lei/215/1989 redirects to /dr/legislacao-consolidada/decreto-lei/1989-34554075. See spike/FINDINGS.md.
    id: "EBF",
    name: "Estatuto dos Benefícios Fiscais",
    dre: {
      tipo: "decreto-lei",
      key: "1989-34554075",
      root: "Diploma > Anexo",
      since: {
        published: "2008-06-26",
        inForce: "2008-07-01",
        note: "Decreto-Lei n.º 108/2008 (in force 2008-07-01) republished the EBF and renumbered its articles, so an earlier " +
          "article with this number may be about something else, and DRE misdates some of the earlier texts. " +
          "For an earlier date, read the EBF as then in force in the Diário da República.",
      },
    },
    portal: {
      folder: "bf_rep",
      index: "estatuto-dos-beneficios-fiscais-indice.aspx",
      prefix: "ebf",
      // ebf-artigo-24-ordm-a, ebf-artigo-22-ordm, ebf-artigo-41-o-b, bf66c, ebf059j
      pages: /^(?:ebf-artigo-\d+-(?:ordm|o)(?:-[a-z]?)?|e?bf\d+[a-z]{0,2})\.aspx$/,
    },
  },
];

export function findCode(id: string): CodeSource | undefined {
  return CODES.find((c) => c.id === id.toUpperCase());
}
