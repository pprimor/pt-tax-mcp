// Client for the internal JSON services of diariodarepublica.pt (an OutSystems app).
// Protocol learned from LawAgents/pt scripts/dre_client.py (MIT): screen services are
// POST /dr/screenservices/dr/<Module>/<Screen>/<Action>, versioned by the module token from
// /dr/moduleservices/moduleinfo and an apiVersion read from the screen's JS.

const SITE = "https://diariodarepublica.pt";
const BASE = `${SITE}/dr/`;
const ANON_CSRF = "T6C+9iB49TLra4jEsMeSckDMNhQ="; // OutSystems' public anonymous token
export const USER_AGENT = "pt-tax-mcp (+https://github.com/pprimor/pt-tax-mcp)";

export class DreError extends Error {}
/** The services answered in a shape we don't know: the site changed. Stop, publish nothing. */
export class ServiceChanged extends DreError {}

export type Fetch = typeof fetch;

export interface DreOptions {
  fetch?: Fetch;
  /** Minimum gap between request starts, in ms. Two per second is the courtesy limit. */
  minInterval?: number;
  log?: (msg: string) => void;
}

export class Dre {
  private fetch: Fetch;
  private minInterval: number;
  private log: (msg: string) => void;
  private nextStart = 0;
  private moduleVersion = "";
  private urlVersions: Record<string, string> = {};
  private apiVersions = new Map<string, string>();
  /** Codes that share a diploma (CIVA and RITI) share its snapshots. Only one diploma is kept at a time
   *  (they are megabytes each), so such codes must be listed next to each other. */
  private snapshots = new Map<string, Promise<any>>();
  private snapshotsOf = "";
  requests = 0;

  constructor(opts: DreOptions = {}) {
    this.fetch = opts.fetch ?? fetch;
    this.minInterval = opts.minInterval ?? 550;
    this.log = opts.log ?? ((m) => console.error(m));
  }

  private async request(url: string, init?: RequestInit): Promise<Response> {
    const now = Date.now();
    const start = Math.max(now, this.nextStart);
    this.nextStart = start + this.minInterval;
    if (start > now) await new Promise((r) => setTimeout(r, start - now));
    this.requests++;
    const res = await this.fetch(url, {
      ...init,
      headers: { "User-Agent": USER_AGENT, ...init?.headers },
      signal: AbortSignal.timeout(init?.method === "POST" ? 600_000 : 120_000),
    });
    if (res.status === 429 || res.status === 503) throw new DreError(`HTTP ${res.status} for ${url}: asked to slow down`);
    if (!res.ok) throw new DreError(`HTTP ${res.status} for ${url}`);
    return res;
  }

  private async refresh(): Promise<void> {
    const mi = await (await this.request(BASE + "moduleservices/moduleinfo")).json();
    if (!mi?.manifest?.versionToken) throw new ServiceChanged("moduleinfo has an unknown shape");
    this.moduleVersion = mi.manifest.versionToken;
    this.urlVersions = mi.manifest.urlVersions ?? {};
    this.apiVersions.clear();
  }

  private async apiVersion(module: string, screen: string, action: string): Promise<string> {
    const key = `${module}/${screen}/${action}`;
    let v = this.apiVersions.get(key);
    if (!v) {
      const path = `/dr/scripts/dr.${module}.${screen}.mvc.js`;
      const js = await (await this.request(SITE + path + (this.urlVersions[path] ?? ""))).text();
      const m = js.match(new RegExp(`callDataAction\\("${action}", "[^"]*", "[^"]*", "([^"]*)"`));
      if (!m) throw new ServiceChanged(`apiVersion of ${action} not found in ${path}`);
      v = m[1];
      this.apiVersions.set(key, v);
    }
    return v;
  }

  /** Call a screen DataAction and return its `data` object. */
  async dataAction(module: string, screen: string, action: string, variables: object): Promise<any> {
    if (!this.moduleVersion) await this.refresh();
    for (let attempt = 0; attempt < 3; attempt++) {
      const body = {
        versionInfo: { moduleVersion: this.moduleVersion, apiVersion: await this.apiVersion(module, screen, action) },
        viewName: `${module}.${screen}`,
        screenData: { variables },
        clientVariables: {},
      };
      const res = await this.request(`${BASE}screenservices/dr/${module}/${screen}/${action}`, {
        method: "POST",
        headers: { "X-CSRFToken": ANON_CSRF, Accept: "application/json", "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => {
        throw new ServiceChanged(`${action}: answer is not JSON`);
      });
      if (j.versionInfo?.hasModuleVersionChanged || j.versionInfo?.hasApiVersionChanged) {
        this.log("DRE redeployed; refreshing version tokens");
        await this.refresh();
        continue;
      }
      if (j.exception || !j.data) throw new DreError(`${action}: ${JSON.stringify(j.exception).slice(0, 300)}`);
      return j.data;
    }
    throw new ServiceChanged(`${action}: no usable answer after retries`);
  }

  /** Resolve a consolidated-legislation page (tipo "lei", key "2014-70048167") to its metadata. */
  async consolidatedInfo(tipo: string, key: string): Promise<any> {
    const fragId = key.split("-").at(-1)!;
    const d = await this.dataAction("LegislacaoConsolidada", "LegCons_Detalhe",
      "DataActionGetDiplomaFragByIdAndApplicationSetting", { Tipo: tipo, Key: key, DiplomaFragId: fragId });
    if (d.IsSitemapErro || !d.ConsolidadaConteudoDetalhe?.DiplomaFrag?.DiplomaLegisId) {
      throw new ServiceChanged(`no consolidated diploma at ${tipo}/${key}`);
    }
    return d.ConsolidadaConteudoDetalhe;
  }

  /** A diploma as published, not consolidated (tipo "portaria", key "480-a-2025-993056222"). Plain text in `Texto`. */
  async diploma(tipo: string, key: string): Promise<any> {
    const d = await this.dataAction("Legislacao_Conteudos", "Conteudo_Detalhe", "DataActionGetAllConteudoDetalheData", { Tipo: tipo, Key: key });
    if (!d.DetalheConteudo?.Texto || !d.DetalheConteudo.LinkSitemap) throw new ServiceChanged(`no diploma at ${tipo}/${key}`);
    return d.DetalheConteudo;
  }

  /**
   * The whole consolidated text. With `asPublishedOn` (YYYY-MM-DD) DRE returns the consolidation
   * as it stood after everything *published* up to that date — not what was in force on it.
   */
  consolidated(diplomaLegisId: string, asPublishedOn?: string): Promise<any> {
    if (diplomaLegisId !== this.snapshotsOf) {
      this.snapshots.clear();
      this.snapshotsOf = diplomaLegisId;
    }
    const key = asPublishedOn ?? "current";
    if (!this.snapshots.has(key)) {
      const p = this.fetchConsolidated(diplomaLegisId, asPublishedOn);
      p.catch(() => this.snapshots.delete(key));
      this.snapshots.set(key, p);
    }
    return this.snapshots.get(key)!;
  }

  private async fetchConsolidated(diplomaLegisId: string, asPublishedOn?: string): Promise<any> {
    const v: Record<string, unknown> = { DiplomaLegisId: diplomaLegisId, DiplomaFragId: "0", GetDiplomaFragByIdAndApplicationSetting: {} };
    if (asPublishedOn) v.DataSelecionada = asPublishedOn;
    const d = await this.dataAction("LegislacaoConsolidada", "LegCons_Detalhe", "DataActionGetData", v);
    if (!Array.isArray(d?.LegConsBase?.List)) throw new ServiceChanged("consolidated text has an unknown shape");
    return d;
  }
}

export const dreUrl = (path: string) => SITE + path;
