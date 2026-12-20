// The SQLite snapshot: written by the ingester, read by the MCP server.
import { DatabaseSync } from "node:sqlite";
import type { IasValue } from "../dre/ias.ts";
import type { Amendment, ArticleVersion } from "../dre/parse.ts";
import type { PortalArticle } from "../portal/scrape.ts";

const SCHEMA = `
create table if not exists meta (key text primary key, value text);
create table if not exists codes (
  id text primary key, name text, dre_legis_id text, dre_url text, eli text,
  consolidated_on text, ingested_at text
);
create table if not exists versions (
  rowid integer primary key,
  id text unique,               -- DRE FragmentoVersao.Id
  code text, article text, num integer, suffix text,
  heading text, path text, text text,
  in_force_from text,           -- YYYY-MM-DD
  in_force_to text,             -- inclusive; null while current
  published text,
  changed_by text, changed_by_url text,
  effects_from text,            -- "produz efeitos a partir de", when DRE gives one
  revoked integer,
  incomplete integer,           -- DRE left a "(ver documento original)" placeholder, usually for a table
  superseded integer default 0, -- replaced by a version starting the same day (e.g. a rectification)
  in_force_unknown integer default 0 -- DRE gave no in-force date: in_force_from is the amendment's publication date
);
create index if not exists versions_lookup on versions (code, article, in_force_from);
create virtual table if not exists versions_fts using fts5 (
  heading, text, content='versions', content_rowid='rowid',
  tokenize="unicode61 remove_diacritics 2"
);
create table if not exists amendments (
  code text, article text, kind text, by_article text, diploma text, url text,
  published text, in_force text, effects_from text
);
create index if not exists amendments_lookup on amendments (code, article);
create index if not exists amendments_published on amendments (published);
create table if not exists portal (
  code text, article text, heading text, text text, notes text, revoked integer, url text, retrieved_at text,
  primary key (code, article)
);
create table if not exists ias (
  year integer primary key, amount text, article text, effects text, diploma text, url text, pdf text, published text
);
`;

export function openDb(path: string, opts: { readOnly?: boolean } = {}): DatabaseSync {
  const db = new DatabaseSync(path, { readOnly: opts.readOnly ?? false });
  if (!opts.readOnly) db.exec(SCHEMA);
  return db;
}

const dayBefore = (d: string) => new Date(Date.parse(d + "T00:00:00Z") - 86_400_000).toISOString().slice(0, 10);

/**
 * Turn every fetched version of a code into non-overlapping in-force intervals per article.
 * Versions are keyed by DRE's version id, so fetching the same version in several snapshots is harmless.
 */
export function writeCode(db: DatabaseSync, code: string, versions: ArticleVersion[], info: Record<string, string>): void {
  const byId = new Map(versions.map((v) => [v.versionId, v]));
  const byArticle = new Map<string, ArticleVersion[]>();
  for (const v of byId.values()) (byArticle.get(v.article) ?? byArticle.set(v.article, []).get(v.article)!).push(v);

  db.exec("begin");
  try {
    db.prepare("delete from versions where code = ?").run(code);
    db.prepare("delete from amendments where code = ?").run(code);
    db.prepare(`insert or replace into codes (id, name, dre_legis_id, dre_url, eli, consolidated_on, ingested_at)
      values (?, ?, ?, ?, ?, ?, ?)`).run(code, info.name, info.legisId, info.url, info.eli, info.consolidatedOn, new Date().toISOString());

    const insV = db.prepare(`insert into versions (id, code, article, num, suffix, heading, path, text, in_force_from, in_force_to,
      published, changed_by, changed_by_url, effects_from, revoked, incomplete, superseded, in_force_unknown)
      values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const insA = db.prepare(`insert into amendments (code, article, kind, by_article, diploma, url, published, in_force, effects_from)
      values (?,?,?,?,?,?,?,?,?)`);

    for (const [article, list] of byArticle) {
      list.sort((a, b) => a.inForceFrom.localeCompare(b.inForceFrom) || a.published.localeCompare(b.published));
      // A re-emitted fragment (no amendment of its own) with the same text and state as the version
      // before it is the same version, not a new one.
      for (let i = list.length - 1; i > 0; i--) {
        const v = list[i], prev = list[i - 1];
        if (v.inferred && v.text === prev.text && v.revoked === prev.revoked) list.splice(i, 1);
      }
      list.forEach((v, i) => {
        const next = list.slice(i + 1).find((n) => n.inForceFrom > v.inForceFrom);
        const superseded = list.slice(i + 1).some((n) => n.inForceFrom === v.inForceFrom);
        insV.run(v.versionId, code, article, v.num, v.suffix, v.heading, v.path, v.text, v.inForceFrom,
          next ? dayBefore(next.inForceFrom) : null, v.published, v.changedBy?.diploma ?? null, v.changedBy?.url ?? null,
          v.changedBy?.effectsFrom ?? null, v.revoked ? 1 : 0, /ver documento original/i.test(v.text) ? 1 : 0, superseded ? 1 : 0,
          v.inForceUnknown ? 1 : 0);
      });
      // The newest version carries the complete amendment list.
      const newest = list.reduce((a, b) => (b.history.length > a.history.length ? b : a));
      for (const h of newest.history as Amendment[]) {
        insA.run(code, article, h.kind, h.byArticle, h.diploma, h.url, h.published, h.inForce, h.effectsFrom);
      }
    }
    db.exec("insert into versions_fts (versions_fts) values ('rebuild')");
    db.exec("commit");
  } catch (e) {
    db.exec("rollback");
    throw e;
  }
}

export function writePortal(db: DatabaseSync, code: string, rows: PortalArticle[]): void {
  db.exec("begin");
  db.prepare("delete from portal where code = ?").run(code);
  const ins = db.prepare("insert into portal (code, article, heading, text, notes, revoked, url, retrieved_at) values (?,?,?,?,?,?,?,?)");
  const now = new Date().toISOString();
  for (const r of rows) ins.run(code, r.article, r.heading, r.text, r.notes, r.revoked ? 1 : 0, r.url, now);
  db.exec("commit");
}

/**
 * Replace DRE's chapter/section paths with Portal's, for a code whose DRE paths are wrong (CIS).
 * Every version of an article gets its current path. Returns the numbered articles Portal has no path for;
 * they are left without one rather than with DRE's.
 */
export function setPortalPaths(db: DatabaseSync, code: string, paths: Map<string, string>): string[] {
  const articles = db.prepare("select distinct article, num from versions where code = ?").all(code) as { article: string; num: number }[];
  const missing: string[] = [];
  const upd = db.prepare("update versions set path = ? where code = ? and article = ?");
  db.exec("begin");
  for (const { article, num } of articles) {
    const p = paths.get(article);
    if (p === undefined && num < 10_000) missing.push(article);
    upd.run(p ?? "", code, article);
  }
  db.exec("commit");
  return missing;
}

export function writeIas(db: DatabaseSync, rows: IasValue[]): void {
  db.exec("begin");
  db.exec("delete from ias");
  const ins = db.prepare("insert into ias (year, amount, article, effects, diploma, url, pdf, published) values (?,?,?,?,?,?,?,?)");
  for (const r of rows) ins.run(r.year, r.amount, r.article, r.effects, r.diploma, r.url, r.pdf, r.published);
  db.exec("commit");
}
