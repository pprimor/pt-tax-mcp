// Spike: can we read CIRS, with article version history, from DRE's OutSystems JSON services?
// Protocol learned from LawAgents/pt scripts/dre_client.py (MIT).
import { writeFileSync, mkdirSync } from "node:fs";

const BASE = "https://diariodarepublica.pt/dr/";
const SITE = "https://diariodarepublica.pt";
const ANON_CSRF = "T6C+9iB49TLra4jEsMeSckDMNhQ=";
const UA = "pt-tax-mcp-spike/0.0 (+https://github.com/pprimor/pt-tax-mcp)";
const OUT = new URL("./out/", import.meta.url);
mkdirSync(OUT, { recursive: true });

let last = 0;
async function throttled(url: string, init?: RequestInit): Promise<Response> {
  const wait = last + 600 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const res = await fetch(url, { ...init, headers: { "User-Agent": UA, ...(init?.headers ?? {}) } });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res;
}

let version = "";
let urlVersions: Record<string, string> = {};
const scripts = new Map<string, string>();

async function screenJs(module: string, screen: string): Promise<string> {
  const path = `/dr/scripts/dr.${module}.${screen}.mvc.js`;
  if (!scripts.has(path)) scripts.set(path, await (await throttled(SITE + path + (urlVersions[path] ?? ""))).text());
  return scripts.get(path)!;
}

async function dataAction(module: string, screen: string, action: string, variables: object) {
  if (!version) {
    const mi = await (await throttled(BASE + "moduleservices/moduleinfo")).json();
    version = mi.manifest.versionToken;
    urlVersions = mi.manifest.urlVersions;
  }
  const js = await screenJs(module, screen);
  const m = js.match(new RegExp(`callDataAction\\("${action}", "[^"]*", "[^"]*", "([^"]*)"`));
  if (!m) throw new Error(`apiVersion for ${action} not found`);
  const body = {
    versionInfo: { moduleVersion: version, apiVersion: m[1] },
    viewName: `${module}.${screen}`,
    screenData: { variables },
    clientVariables: {},
  };
  const res = await throttled(`${BASE}screenservices/dr/${module}/${screen}/${action}`, {
    method: "POST",
    headers: { "X-CSRFToken": ANON_CSRF, Accept: "application/json", "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify(body),
  });
  const j = await res.json();
  if (j.exception || !j.data) throw new Error(`${action}: ${JSON.stringify(j.exception).slice(0, 300)}`);
  return j.data;
}

const step = process.argv[2] ?? "codigos";

if (step === "codigos") {
  const d = await dataAction("MenusParaPesquisa", "LegislacaoPorCodigo", "DataActionGetCodigos", {});
  const list = d.CodigosList.List.map((x: any) => x.DiplomaFrag);
  writeFileSync(new URL("codigos.json", OUT), JSON.stringify(list, null, 1));
  for (const c of list) console.log(c.DiplomaLegisId, "|", c.Designacao, "|", c.ConteudoTitle);
}

if (step === "actions") {
  // Every DataAction the consolidated-legislation screen can call: one of them should be previous versions.
  await dataAction("MenusParaPesquisa", "LegislacaoPorCodigo", "DataActionGetCodigos", {}).catch(() => {});
  for (const [mod, scr] of [["LegislacaoConsolidada", "LegCons_Detalhe"]]) {
    const js = await screenJs(mod, scr);
    for (const m of js.matchAll(/callDataAction\("([^"]+)", "([^"]*)"/g)) console.log(mod, scr, m[1], m[2]);
    for (const m of js.matchAll(/callServerAction\("([^"]+)", "([^"]*)"/g)) console.log("server", m[1], m[2]);
    writeFileSync(new URL(`${scr}.mvc.js`, OUT), js);
  }
}

if (step === "consolidated") {
  const id = process.argv[3];
  const d = await dataAction("LegislacaoConsolidada", "LegCons_Detalhe", "DataActionGetData", {
    DiplomaLegisId: id, DiplomaFragId: "0", GetDiplomaFragByIdAndApplicationSetting: {},
  });
  writeFileSync(new URL(`cons-${id}.json`, OUT), JSON.stringify(d));
  const frags = d.LegConsBase.List;
  console.log("fragments:", frags.length, "DataUltimaConsolidada:", d.DataUltimaConsolidada,
    "Current/Last cons:", d.CurrentConsolidacaoId, d.LastConsolidacaoId, "multiple:", d.IsMultipleConsolidation);
  const withPrev = frags.filter((f: any) => f.ConsolidacaoFragmento.FragmentoVersoesAnterioresId !== "0");
  console.log("fragments with previous versions:", withPrev.length);
  for (const f of frags.filter((f: any) => /^Artigo (68|53)\.º$/.test(f.FragmentoVersao.Tituo))) {
    const v = f.FragmentoVersao, c = f.ConsolidacaoFragmento;
    console.log("\n==", c.FullName, "|", v.Epigrafe, "| em vigor desde", v.DataEntradaVigor, "| prev:", c.FragmentoVersoesAnterioresId);
    console.log(c.AssociacaoDescription);
    console.log(v.Texto.slice(0, 700));
  }
}

if (step === "call") {
  // node spike/dre.ts call <Module> <Screen> <Action> '<json variables>' <outname>
  const [, , , mod, scr, act, vars, name] = process.argv;
  const d = await dataAction(mod, scr, act, JSON.parse(vars));
  writeFileSync(new URL(`${name}.json`, OUT), JSON.stringify(d));
  console.log(JSON.stringify(d).slice(0, 1500));
}
