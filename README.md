# pt-tax-mcp

An MCP server that gives LLMs the **verbatim text of Portuguese tax law**, with the source,
the law that last amended each article, and the dates each version was in force. It doesn't
summarise or interpret anything; that's left to the model and to you.

Codes: **CIRS**, **CIRC**, **CIVA** (with Listas I e II as article `LISTAS`), **RITI**, **CIS** (Código do Imposto do
Selo, with the Tabela Geral as article `TGIS`) and **EBF** (Estatuto dos Benefícios Fiscais). LGT, CIMI/CIMT, CPPT and RGIT are planned.

Em português, para contabilistas: [README.pt.md](README.pt.md).

## Why

LLMs answer Portuguese tax questions from stale training data. Tax law changes every year
(sometimes twice), and an answer about "the IRS brackets" is wrong unless it's tied to a date.
This server answers "what did the law say, on which day, according to which amendment?", so
the model can cite instead of guess.

## Tools

| Tool | What it returns |
|---|---|
| `get_article(code, article, as_of?)` | Text in force on `as_of` (default today), amending law, in-force interval, other versions in force during the same year, and a Portal das Finanças cross-check |
| `article_history(code, article)` | Every version since the base consolidation, and every amendment DRE records |
| `search(query, code?, as_of?)` | Accent-insensitive full-text search over the articles in force on a date |
| `recent_changes(since, until?, code?)` | Article versions that came into force in a date range |
| `table_of_contents(code, as_of?)` | Articles by chapter/section |
| `get_ias(year?)` | The indexante dos apoios sociais for a year, quoted from the portaria that set it (2017–2026; 2021 had none) |
| `list_codes()` | Codes, sources, snapshot date |

## Dates, honestly

- **In force ≠ applicable to a tax year.** Lei 55-A/2025 changed the IRS rates from 2025-07-23,
  but applied to all 2025 income. DRE records only the in-force date. `get_article` therefore lists every
  version in force during the year you ask about, and says when a mid-year amendment might apply to the whole year.
  Reading the amending law's transitional provisions is up to the model.
- Portal das Finanças often records the amending law's **transitional provisions** next to the article
  ("Norma transitória", "Produção de efeitos", "Nota: Artigo 236.º da Lei n.º 82/2023…"), e.g. that the new
  art. 78.º-E n.º 10 limit applies "a partir do ano de 2027". `get_article` always shows those notes.
- History starts at each code's base consolidation (the 2014 republication for CIRS and CIRC).
- **The Tabela Geral do Imposto do Selo starts in 2023.** DRE carries it in two annexes whose histories split in 2017:
  each misses amendments the other has, and one is truncated. From Lei 24-D/2022 (in force 2023-01-01) it is
  complete. `TGIS` is served from then on; for an earlier date the server says why it has nothing.
  DRE also files CIS articles under the 1999 chapters, before the 2003 renumbering, so CIS's chapters come from
  the Portal das Finanças index. See `spike/FINDINGS.md`.
- **The EBF starts in July 2008.** DL 108/2008 republished it and renumbered its articles, so before then the same number
  may be another article, and DRE misdates some of the earlier texts. For an earlier date the server says so.
- DRE sometimes replaces a table with "(ver documento original)". Those versions are flagged; when the
  current one is affected, the Portal das Finanças text is shown alongside.

## The IAS

Many limits in tax and social-security law are multiples of the IAS, which a portaria updates every year. The portarias
are listed in `src/indexes.ts` by their DRE detail key (find it through the ELI, lowercase suffix:
`data.dre.pt/eli/port/480-a/2025/12/30/p/dre/pt/html`). The ingester reads each one as published and takes the amount
from its own sentence ("O valor do IAS para o ano de 2026 é de € 537,13."); a portaria whose wording or year doesn't
match stops the ingest. Add the new portaria each December or January.

## Adding a code

Find the code's consolidated page on DRE. If it isn't in DRE's list of codes, follow its ELI link:
`https://data.dre.pt/eli/dec-lei/102/2008/p/cons/<YYYYMMDD>/pt/html` redirects to
`/dr/legislacao-consolidada/decreto-lei/2008-34500675`. Then add an entry to `src/codes.ts` with the fragment path
under which the code's articles live (`Diploma > Anexo IV` for CIVA). Codes that share a diploma must be listed
next to each other so they share snapshots. A table annexed outside the code's own fragment path (CIS's Tabela Geral)
goes in `dre.named`, with a `from` date if DRE's earlier history of it is wrong. If DRE's chapter tree is wrong, set
`portal.paths` to take chapters from the Portal index. If a republication renumbered the code, start its history there
with `dre.since`. If Portal's page names don't share a prefix (the EBF's don't), match them with `portal.pages`.

Check that the consolidation is maintained: a code republished as an annex of another diploma may be frozen there
(the RITI annexed to DL 102/2008 stops in 2008; its own DL 290/92 consolidation is current). `article_history`
on a frequently amended article shows it quickly.

## Sources

- **Diário da República** consolidated legislation: the authoritative consolidation, with
  per-article versions. Read through the site's own JSON services, the way LawAgents/pt figured out
  ([LawAgents/pt](https://github.com/LawAgents/pt), MIT).
- **Portal das Finanças**: the Tax Authority's (AT) own consolidation of the current text, used as a cross-check. Amounts must match exactly;
  Portal's provenance annotations, revocation placeholders and pre-1990-agreement spelling are ignored. In December 2026 the two agree on 665 of 695
  current articles (CIRS 192/195, CIRC 158/171, CIVA 120/124, CIS 71/78, EBF 124/127). The rest are DRE omitting a table that Portal has (CIRS 68.º-A, 100.º; CIRC 87.º-A, 105.º-A),
  Portal notes inline in the text, Portal not yet showing a recent amendment (CIRS 78.º-A, Lei 67/2026: `get_article` says DRE's text is the newer one when the
  dates show it), and real differences:
  CIVA 78.º n.º 8; CIS 7.º n.º 6, which DRE has and Portal doesn't; and the Tabela Geral, where DRE's verba 29.2 runs into
  verba 30 and Portal writes 17.2.4's rate as "0.141". `node bin/compare.ts` prints the current report.
- **Known errors in DRE's consolidation** are listed in `src/errata.ts`, each with the evidence from the amending law:
  EBF 59.º-D n.º 12 misses Lei 110/2017's amendment (130 % instead of 140 %), and CIRC 9.º, 10.º, 51.º, 53.º and 60.º miss or garble later amendments. For these, `get_article`
  says what is wrong and quotes Portal's text (for a past version with the same error, it names the law to read). Each entry names the faulty DRE version and the faulty text; when DRE replaces the version
  or corrects it in place, the ingester warns, so the entry can be checked and removed. DRE does correct errors reported to it: CIVA 1.º and 18.º in December 2026.
- **Errors in DRE's amendment records** are listed there too, and corrected when the snapshot is built: mistyped dates (Lei 83-C/2013
  revoking EBF 32.º and 42.º from 2004 instead of 2014), a revocation of another law's article (CIRC 9.º), and an amendment
  DRE doesn't record (Lei 82-B/2014, which lowered the CIRC 87.º rate from 23 % to 21 % in 2015). Answers that depend on a correction say so.

Consolidated texts have no legal value. Always confirm in the Diário da República before relying on one.

The ingester sends at most two requests per second to each site, with an identifying User-Agent.
Users of the server never contact either site: it reads a local SQLite snapshot.

## Use

### Hosted

A public instance runs at

```
https://pt-tax-mcp-50022474516.europe-west1.run.app/mcp
```

over Streamable HTTP, with no sign-in. Add it as a custom connector:

- **Claude** (claude.ai, and the apps on the same account): Plugins → Add → Add custom connector, paste the URL,
  leave Sign-in method on "No sign-in".
- **ChatGPT**: Plugins → Add → Add custom MCP server, paste the URL, Authentication "No authentication".
- **Claude Code**: `claude mcp add --transport http pt-tax https://pt-tax-mcp-50022474516.europe-west1.run.app/mcp`

Both web clients work on their free plans. The instance is free and has no availability guarantee. It logs
which tool was called on which code, never the arguments. It picks up each weekly snapshot within a day.

### Local

Requires Node ≥ 24.

Claude Code, as a plugin:

```
/plugin install pt-tax-mcp --marketplace pprimor/pt-tax-mcp
```

or as a plain MCP server:

```sh
claude mcp add pt-tax -- npx -y pt-tax-mcp
```

Other clients: run `npx -y pt-tax-mcp` as a stdio server. It's listed in the
[MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.pprimor/pt-tax-mcp`.

On first run the server downloads the latest snapshot (about 1.5 MB) from this repo's
[releases](https://github.com/pprimor/pt-tax-mcp/releases) to `~/.cache/pt-tax-mcp/pt-tax.db`.
A workflow rebuilds the snapshot every Monday. The server refreshes its copy when it's more than a week old,
and keeps the old one if the refresh fails. `list_codes` shows the snapshot's date.

To use your own snapshot, pass `--db <path>` or set `$PT_TAX_DB`. The server doesn't download or refresh
a snapshot at either of those paths.

## Develop

A release bumps the version in `package.json`, `server.json` (twice), and the plugin's `plugin.json` and `.mcp.json`;
`test/release.test.ts` fails until they agree. Then push a `v<version>` tag: it deploys the hosted instance, and
`publish.yml` publishes to npm and then to the MCP Registry. If that fails half way, run the workflow again: it skips what
is already published. New plugin installs fail from the push to `main` until npm has the version, so push both together.

```sh
pnpm install
node bin/ingest.ts --db data/pt-tax.db   # build a snapshot: ~1 min DRE + ~10 min Portal for CIRS
claude mcp add pt-tax -- node "$PWD/bin/server.ts" --db "$PWD/data/pt-tax.db"

pnpm test           # unit + MCP end-to-end tests on recorded fixtures, no network
node bin/compare.ts # DRE vs Portal das Finanças agreement report for the snapshot
pnpm exec tsc --noEmit
node spike/dre.ts   # the original DRE exploration; see spike/FINDINGS.md
```

Node ≥ 24 provides `node:sqlite` with FTS5 and runs the TypeScript sources directly.

### Hosting

`bin/http.ts` serves the same tools over Streamable HTTP at `/mcp`, stateless, plus `/health`. It downloads the
snapshot at startup and swaps in a new one, without a restart, when its copy is more than a day old (checked every
6 hours). The `Dockerfile` builds it. The hosted instance is on Cloud Run, deployed by
`.github/workflows/deploy.yml` on a `v*` tag (or by hand from main), through Workload Identity Federation: no key is
stored. A tag must match `package.json`'s version. By hand:

```sh
gcloud run deploy pt-tax-mcp --source . --region europe-west1
```

| Variable | Default | |
|---|---|---|
| `PORT` | `8080` | |
| `PT_TAX_DB` | `~/.cache/pt-tax-mcp/pt-tax.db` | snapshot path |
| `RATE_PER_MINUTE` | `120` | per client, per instance |
| `CLIENT_IP_HEADER` | unset (socket address) | `x-forwarded-for` behind Cloud Run |
| `TRUSTED_HOPS` | `1` | entries counted from the right of that header that proxies added |

Logs name the method, tool and code of each request, and why a request was rejected; never arguments.

## License

MIT. The law texts in the snapshot are official texts from the Diário da República and Portal das Finanças.
