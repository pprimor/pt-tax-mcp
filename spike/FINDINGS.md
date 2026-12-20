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
