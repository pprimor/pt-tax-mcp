// Read side of the snapshot. Every answer carries its provenance; nothing here interprets the law.
import type { DatabaseSync } from "node:sqlite";
import { NAMED } from "../dre/parse.ts";

export interface Version {
  /** DRE's FragmentoVersao.Id */
  id: string;
  code: string;
  article: string;
  heading: string;
  path: string;
  text: string;
  in_force_from: string;
  in_force_to: string | null;
  published: string;
  changed_by: string | null;
  changed_by_url: string | null;
  effects_from: string | null;
  revoked: number;
  incomplete: number;
  in_force_unknown: number;
}

const today = () => new Date().toISOString().slice(0, 10);

/** "68", "68.º", "Artigo 78.º-H", "78 h" → "68" / "78-H"; "Lista II" → "LISTAS"; "verba 17.1", "Tabela Geral" → "TGIS" */
export function normalizeArticle(input: string): string {
  for (const [id, n] of Object.entries(NAMED)) if (n.refersTo.test(input)) return id;
  const m = input.replace(/artigo|art\.?/i, "").trim().match(/^(\d+)\s*\.?\s*º?\s*-?\s*([a-z]{1,2})?$/i);
  return m ? (m[2] ? `${m[1]}-${m[2].toUpperCase()}` : m[1]) : input.trim();
}

export class Store {
  private db: DatabaseSync;
  /** Snapshots built before the column existed read as "date given by DRE". */
  private inForceUnknown: string;
  constructor(db: DatabaseSync) {
    this.db = db;
    const cols = db.prepare("select name from pragma_table_info('versions')").all() as { name: string }[];
    this.inForceUnknown = cols.some((c) => c.name === "in_force_unknown") ? "in_force_unknown" : "0 as in_force_unknown";
  }

  codes() {
    return this.db.prepare(`select c.id, c.name, c.dre_url, c.eli, c.consolidated_on, c.ingested_at,
      (select count(distinct article) from versions v where v.code = c.id) articles from codes c order by c.id`).all();
  }

  /** The version in force on `asOf`, plus every version that started in the same calendar year. */
  article(code: string, article: string, asOf = today()) {
    const all = this.history(code, article);
    if (!all.length) return null;
    const inForce = all.find((v) => v.in_force_from <= asOf && (v.in_force_to === null || v.in_force_to >= asOf)) ?? null;
    const year = asOf.slice(0, 4);
    const sameYear = all.filter((v) => v !== inForce && v.in_force_from.startsWith(year));
    return { inForce, sameYear, earliest: all[0].in_force_from };
  }

  history(code: string, article: string): Version[] {
    return this.db.prepare(`select id, code, article, heading, path, text, in_force_from, in_force_to, published,
      changed_by, changed_by_url, effects_from, revoked, incomplete, ${this.inForceUnknown} from versions
      where code = ? and article = ? and superseded = 0 order by in_force_from`).all(code, article) as unknown as Version[];
  }

  amendments(code: string, article: string) {
    return this.db.prepare(`select kind, by_article, diploma, url, published, in_force, effects_from from amendments
      where code = ? and article = ? order by published desc`).all(code, article);
  }

  /** Full-text search over versions in force on `asOf`. Returns references and snippets, not full text. */
  search(query: string, opts: { code?: string; asOf?: string; limit?: number } = {}) {
    const terms = query
      .split(/\s+/)
      .map((w) => w.replace(/"/g, ""))
      .filter(Boolean)
      .map((w) => `"${w}"`);
    if (!terms.length) return [];
    // All terms first; if nothing has them all, rank by any of them.
    const all = this.match(terms.join(" "), opts);
    return all.length || terms.length === 1 ? all : this.match(terms.join(" OR "), opts);
  }

  private match(q: string, opts: { code?: string; asOf?: string; limit?: number }) {
    const asOf = opts.asOf ?? today();
    return this.db.prepare(`select v.code, v.article, v.heading, v.path, v.in_force_from, v.in_force_to,
        snippet(versions_fts, 1, '**', '**', ' … ', 24) snippet
      from versions_fts join versions v on v.rowid = versions_fts.rowid
      where versions_fts match ? and v.superseded = 0 and v.revoked = 0
        and v.in_force_from <= ? and (v.in_force_to is null or v.in_force_to >= ?)
        and (? is null or v.code = ?)
      order by bm25(versions_fts, 4.0, 1.0) limit ?`).all(q, asOf, asOf, opts.code ?? null, opts.code ?? null, opts.limit ?? 10);
  }

  /** Versions that came into force in [since, until], newest first. */
  changes(since: string, opts: { code?: string; until?: string } = {}) {
    return this.db.prepare(`select code, article, heading, in_force_from, ${this.inForceUnknown}, published, changed_by, changed_by_url, revoked
      from versions where superseded = 0 and in_force_from >= ? and in_force_from <= ? and (? is null or code = ?)
        and published > (select min(published) from versions v2 where v2.code = versions.code)
      order by in_force_from desc, code, num, suffix`).all(since, opts.until ?? "9999-12-31", opts.code ?? null, opts.code ?? null);
  }

  tableOfContents(code: string, asOf = today()) {
    return this.db.prepare(`select article, heading, path, revoked from versions
      where code = ? and superseded = 0 and in_force_from <= ? and (in_force_to is null or in_force_to >= ?)
      order by num, suffix`).all(code, asOf, asOf);
  }

  portal(code: string, article: string) {
    return this.db.prepare("select heading, text, notes, revoked, url, retrieved_at from portal where code = ? and article = ?").get(code, article) as
      | { heading: string; text: string; notes: string; revoked: number; url: string; retrieved_at: string }
      | undefined;
  }

  ias() {
    return this.db.prepare("select year, amount, article, effects, diploma, url, pdf, published from ias order by year").all() as
      { year: number; amount: string; article: string; effects: string | null; diploma: string; url: string; pdf: string; published: string }[];
  }

  builtAt(): string | undefined {
    return (this.db.prepare("select value from meta where key = 'built_at'").get() as any)?.value;
  }
}
