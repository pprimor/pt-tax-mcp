# DRE spike findings (2026-10-25)

Run with `node spike/dre.ts <step>`; raw responses land in `spike/out/` (gitignored).
Protocol learned from LawAgents/pt `scripts/dre_client.py` (MIT).

## Access: plain JSON POSTs, no browser

- `GET /dr/moduleservices/moduleinfo` → `manifest.versionToken` + `urlVersions`.
- `POST /dr/screenservices/dr/<Module>/<Screen>/<Action>` with `versionInfo {moduleVersion, apiVersion}`,
  `screenData.variables`, header `X-CSRFToken: T6C+9iB49TLra4jEsMeSckDMNhQ=` (public anonymous token).
  `apiVersion` is scraped from `/dr/scripts/dr.<Module>.<Screen>.mvc.js`.
- If `versionInfo.hasModuleVersionChanged` comes back, DRE was redeployed: refresh and retry.
- 2 requests/s max, identifying User-Agent (same courtesy as LawAgents).

## Finding a code

1. `MenusParaPesquisa/LegislacaoPorCodigo/DataActionGetCodigos` → 26 codes, each with a `LinkSiteMap`
   such as `/dr/legislacao-consolidada/lei/2014-70048167`. The IDs in that list are all 0. Includes CIRS, CIRC,
   CPPT, CIMI/CIMT. **Missing: CIVA, LGT, EBF, RGIT, Código do Selo.** Those have to be found via search.
2. `LegislacaoConsolidada/LegCons_Detalhe/DataActionGetDiplomaFragByIdAndApplicationSetting`
   `{Tipo:"lei", Key:"2014-70048167", DiplomaFragId:"70048167"}` → `DiplomaLegisId` (CIRS = `66022085`, anchored
   on the Lei 82-E/2014 republication) plus an ELI link `https://data.dre.pt/eli/lei/82-e/2014/p/cons/20260603/pt/html`.
3. `.../DataActionGetData {DiplomaLegisId, DiplomaFragId:"0", DataSelecionada?}` → the whole code in one response:
   248 fragments, about 3 s. Each fragment has `Tituo` ("Artigo 68.º"), `Epigrafe`, `Texto` (HTML tables inline),
   `FullName` (chapter path), `DataEntradaVigor`, the amending diploma, and `AlteracoesList`: every amendment ever made,
   with links and "em vigor a partir de" dates.

## Point in time: works, with two traps

`DataSelecionada` returns the consolidation **as published by** that date, keyed on `DataVersao` (publication),
**not as in force** on it:

| DataSelecionada | Art. 68.º version | 1st bracket |
|---|---|---|
| 2025-06-01 | Lei 45-A/2024 (vigor 2025-01-01) | 13,00 % to €8 059 |
| 2025-12-29 | Lei 55-A/2025 (vigor 2025-07-23) | 12,50 % to €8 059 |
| 2025-12-31 | Lei 73-A/2025 (vigor **2026-01-01**, published 2025-12-30) | 12,50 % to €8 342 |

1. **Publication ≠ entry into force.** Asking for 2025-12-31 gives the 2026 text. Ingest one consolidation per
   publication date from `AlteracoesList`, then compute `in_force_from/to` ourselves from the "em vigor" dates.
2. **In force ≠ applicable to the tax year.** Lei 55-A/2025 entered into force 2025-07-23 but applies to all 2025
   income; DRE only says "em vigor a partir de 2025-07-23" (`DataProducaoEfeitos` is empty). Nothing in DRE says
   which version governs a tax year: that lives in the amending law's transitional articles.

## Portal das Finanças cross-check

Portal art. 68.º shows 12,50 % to €8 342, matching DRE's current (2026) version. It agrees with DRE and is up to date.

# Código do Imposto do Selo (2026-12-20)

## Where it lives

- DRE: `lei/1999-34540175` (ELI `lei/150/1999/p/cons/<date>` redirects there), `DiplomaLegisId` 571194.
  Latest consolidation 2025-03-27. Articles under `Diploma > Anexo I` (85 articles).
- Portal: folder `selo`, index `codigo-do-imposto-do-selo-indice.aspx`, pages `selo<N>[a].aspx`;
  TGIS at `ccod-selo-tabgiselo.aspx`.

## Two TGIS annexes, each with half the history

`Diploma > Anexo II` and `Diploma > Anexo III` are both titled "Tabela Geral do Imposto do Selo", and each is
one fragment (not one per verba). Their amendment lists are disjoint:

| Fragment | Amendments | Current text |
|---|---|---|
| Anexo II | 1999 … Lei 42/2016, then Lei 24-D/2022 | Full current TGIS, verbas 1–30 |
| Anexo III | 1999 … Lei 2/2020 | Partial, mislabelled (17.2 carries 17.3's heading), frozen at 2020 |

In the 2017–2022 snapshots neither is right: in 2019 Anexo II gives verba 17.2.1 as 0,07 % (the 2016 rate) and
Anexo III gives 0,128 % but drops most sub-verbas. From Lei 24-D/2022 (in force 2023-01-01) Anexo II is complete
and matches Portal.

DRE defect in the current Anexo II: verba 29.2 ends with a spliced fragment of verba 30
("… 0,0125%. ou com intermediação de prestadores de serviços de criptoativos …").

## Portal's TGIS

A table, current (has verba 30). Revoked verbas keep their old text and rate with "(Revogada pela …)", so a
comparison must drop those rows. Notes ("Produção de efeitos …") and "Versão em vigor até" panels follow it.

## DRE's chapter tree is the 1999 one

DRE files articles under the original chapter headings, not the 2003 renumbering: art. 9.º under
"Capítulo III – Obrigações acessórias e fiscalização" (Portal: "Valor tributável"), art. 12.º under "Taxas" (Portal: art.
22.º is "Taxas"). Article texts and headings are fine; only `path` is wrong.

# Estatuto dos Benefícios Fiscais (2026-12-22)

## Where it lives

- DRE: `decreto-lei/1989-34554075` (ELI `dec-lei/215/1989/p/cons/<date>` redirects there), `DiplomaLegisId` 620928.
  Latest consolidation 2026-08-17. 127 articles under `Diploma > Anexo`; articles 1–13 directly under `Diploma` are
  DL 215/89's own. The chapter tree is right.
- Portal: folder `bf_rep`, index `estatuto-dos-beneficios-fiscais-indice.aspx`, 127 article pages under several names
  (`ebf-artigo-24-ordm-a`, `ebf-artigo-22-ordm`, `ebf-artigo-41-o-b`, `bf66c`, `ebf059j`).

## History is usable from DL 108/2008 only

- DL 108/2008 (published 2008-06-26, in force 2008-07-01) republished the EBF with new numbers: art. 46.º was about
  property funds until then and is about urban buildings since.
- The 1989 snapshot stamps base texts with the article's latest amendment: art. 22.º "Caixas de crédito agrícola mútuo"
  (1989) comes with Lei 31/2024 and an in-force date of 2024-06-29.
- Arts. 1.º and 2.º keep their 2001 wording (DL 198/2001) through the republication.

## DRE defects in the current text

| Article | Defect | Evidence |
|---|---|---|
| 32.º, 42.º | Revocation dated 2004-01-01 instead of 2014-01-01, so the articles seem to be in force today | Lei 83-C/2013, art. 210.º |
| 66.º-A | Lei 42/2016's change dated 2011-01-01 instead of 2017-01-01 | Lei 42/2016, art. 227.º |
| 59.º-D n.º 12 | Original wording (130 %); should be 140 %, with more expenses covered | Lei 110/2017, art. 2.º, absent from DRE's amendment list |
| 44.º-A n.º 5 | The number is missing; the text is there | Portal, Declaração de Retificação 6/2015 |
| 71.º | Alíneas a) and b) of the revoked n.º 6 (Lei 64-A/2008) are left behind, under n.º 7 | Lei 64-A/2008 |

The misdated ones are corrected on ingest (`MISDATED` in `src/errata.ts`) and 59.º-D is an erratum there. The last two change
nothing in substance.

## CIRC: defects in DRE's consolidation (checked 2026-12-23)

| Article | Defect | Evidence |
|---|---|---|
| 92.º | DL 162/2014's change dated 1992-11-05 instead of 2014-11-05 | Published 2014-10-31 with no date of entry into force: 5th day after publication (Lei 74/98, art. 2.º n.º 2) |
| 9.º | Shown as revoked by DL 162/2014 | Its art. 7.º revokes art. 9.º of Lei 2/2014 (the republishing law), not of the code |
| 9.º | Still has the 2014 wording: misses Lei 7-A/2016 (n.º 4), DL 163/2019 (n.º 1 c) and d)) and Lei 82/2023 (n.º 1 d)) | The laws, and Portal's `CIRC_2R/Pages/irc9.aspx`. DRE applied DL 163/2019 to art. 9.º of Lei 2/2014 ("Diploma > Artigo 9.º") |

| 87.º | Has the 21 % rate from 2014-01-21, under Declaração de Retificação 18/2014, which only reworded n.º 3 | Lei 2/2014 has 23 %; Lei 82-B/2014, art. 192.º, lowered it from 2015-01-01 and is absent from DRE's amendment list |
| 53.º n.º 2 | Since 2015, alínea a) in Lei 82-C/2014's wording ("doze períodos") in the place of the opening words | Lei 82-C/2014, art. 2.º; Lei 7-A/2016, art. 133.º; Lei 24-D/2022, art. 227.º |
| 10.º | Misses Lei 36/2021 (n.º 1 a) and c), n.º 3 a)) | Lei 36/2021, art. 12.º, in force 2021-07-01 |
| 60.º n.º 2 | In force; revoked from 2023-01-01 | Lei 24-D/2022, art. 281.º |
| 51.º n.º 6 | Alíneas a) to c) missing since Lei 82-A/2023 | Lei 82-A/2023, art. 3.º, leaves them unchanged ("a) [...]") |
| 87.º-A, 105.º-A | Tables omitted ("ver documento original") | Portal has them |

92.º is in `MISDATED`, 9.º's revocation in `MISATTRIBUTED`, 87.º in `UNRECORDED` and the others in `ERRATA` (`src/errata.ts`).
No other article of Lei 2/2014 has later changes. All but the first three rows came from comparing the CIRC with Portal: its
current text, and the amending laws each article's page lists against DRE's list. Past versions have no such check.

The snapshot at a code's base date labels its undated texts with each article's latest amendment (74 CIRC articles). Later
snapshots repeat most of them without it, but not those amended before the next snapshot, whose base text was dated years later.
`articlesOf` ignores a label published after the text.
