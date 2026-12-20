// The codes this server covers and where each lives in each source.

export interface CodeSource {
  id: string; // "CIRS"
  name: string;
  dre: {
    tipo: string; // URL slug of the consolidated page: /dr/legislacao-consolidada/<tipo>/<key>
    key: string;
    /** Fragment path under which the code's articles live. */
    root: string;
  };
  portal?: {
    /** Folder under info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/ */
    folder: string;
    index: string;
    /** Article page file prefix: irs68.aspx → "irs". */
    prefix: string;
    /** Pages outside the prefix pattern, by article id: { "53": "artigo-53-o-do-civa.aspx" }. */
    extraPages?: Record<string, string>;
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
];

export function findCode(id: string): CodeSource | undefined {
  return CODES.find((c) => c.id === id.toUpperCase());
}
