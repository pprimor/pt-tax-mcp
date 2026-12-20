// Amounts that tax law is indexed to, each set by its own diploma rather than by a code.

/**
 * IAS portarias by the year they set. `key` is the DRE detail page (/dr/detalhe/portaria/<key>), found through
 * the ELI with a lowercase letter suffix: data.dre.pt/eli/port/480-a/2025/12/30/p/dre/pt/html.
 * 2021 has no portaria: the IAS was not updated that year. Add each new one when it is published (December or January).
 */
export const IAS_PORTARIAS: { year: number; key: string }[] = [
  { year: 2017, key: "4-2017-105687067" },
  { year: 2018, key: "21-2018-114545477" },
  { year: 2019, key: "24-2019-117942337" },
  { year: 2020, key: "27-2020-128726978" },
  { year: 2022, key: "294-2021-175780035" },
  { year: 2023, key: "298-2022-204841038" },
  { year: 2024, key: "421-2023-229857697" },
  { year: 2025, key: "6-b-2025-902111932" },
  { year: 2026, key: "480-a-2025-993056222" },
];
