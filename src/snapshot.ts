// Fetch the prebuilt snapshot that the weekly workflow publishes as a GitHub release asset.
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

export const SNAPSHOT_URL = "https://github.com/pprimor/pt-tax-mcp/releases/latest/download/pt-tax.db.gz";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // the workflow publishes weekly

/** Downloads to <path>.tmp and renames on success, so a failed download never replaces a good snapshot. */
export async function download(path: string, url: string, timeoutMs: number): Promise<void> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  try {
    await pipeline(Readable.fromWeb(res.body as ReadableStream) /* DOM vs node:stream/web typings */, createGunzip(), createWriteStream(tmp));
    renameSync(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/**
 * Makes sure a snapshot exists at `path`: downloads it if missing, refreshes it if older than `maxAgeMs` (a week).
 * A failed refresh keeps the old snapshot (the server reports its date through list_codes); a failed first
 * download throws. Logs go to stderr: stdout carries the MCP protocol.
 */
export async function ensureSnapshot(path: string, url = SNAPSHOT_URL, maxAgeMs = MAX_AGE_MS): Promise<void> {
  const age = existsSync(path) ? Date.now() - statSync(path).mtimeMs : Infinity;
  if (age < maxAgeMs) return;
  const first = age === Infinity;
  console.error(`pt-tax-mcp: ${first ? "downloading" : "refreshing"} snapshot from ${url}`);
  try {
    await download(path, url, first ? 120_000 : 15_000);
  } catch (e) {
    if (first) throw e;
    console.error(`pt-tax-mcp: refresh failed (${(e as Error).message}); using the existing snapshot`);
  }
}
