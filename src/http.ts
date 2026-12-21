// Remote MCP over Streamable HTTP, stateless: every POST /mcp gets a fresh server over the current snapshot.
// Public and read-only, so there is no auth. Logs say which tool was called on which code, never the
// arguments: accountants may paste client details into a search.
import { type IncomingMessage, type Server, type ServerResponse, createServer as createNodeServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "./server.ts";
import type { Store } from "./store/query.ts";

export interface HttpOptions {
  /** Called per request, so a refreshed snapshot is picked up without a restart. */
  store: () => Store;
  version: string;
  /** Requests per client per minute. */
  perMinute?: number;
  maxBodyBytes?: number;
  /**
   * Header the proxy puts the client address in (x-forwarded-for on Cloud Run). Unset: the socket address.
   * A list header keeps what the client sent and appends what each proxy saw, so only entries counted from
   * the right can be trusted: `trustedHops` 1 (the default) takes the last one, which Cloud Run's front end adds.
   */
  clientIpHeader?: string;
  trustedHops?: number;
  log?: (line: string) => void;
}

class BodyTooLarge extends Error {}

async function readBody(req: IncomingMessage, max: number): Promise<string> {
  const declared = Number(req.headers["content-length"]);
  if (declared > max) throw new BodyTooLarge();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new BodyTooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// Method and tool names are logged only when they look like identifiers ("tools/list", "server/discover"),
// so a client can't write free text into the logs; anything else is logged as "other".
const METHOD = /^[a-z][a-z0-9_/]{0,39}$/i;
const TOOL = /^[a-z_]{1,40}$/;
/** The transport's own error message, reduced to characters that can't forge a log line. */
const reason = (e: Error) => e.message.replace(/[^\w .:,()/-]/g, "").slice(0, 200);

/** "tools/call search CIRS" for each message: the method, and for tool calls the tool and code only. */
function describe(body: unknown): string {
  const one = (m: any) => {
    if (m?.method === undefined) return "response";
    if (m.method !== "tools/call") return typeof m.method === "string" && METHOD.test(m.method) ? m.method : "other";
    const code = m.params?.arguments?.code;
    const safeCode = typeof code === "string" && /^[A-Za-z]{2,8}$/.test(code) ? ` ${code.toUpperCase()}` : "";
    const name = m.params?.name;
    return `tools/call ${typeof name === "string" && TOOL.test(name) ? name : "other"}${safeCode}`;
  };
  return Array.isArray(body) ? body.map(one).join(", ") : one(body);
}

const MAX_CLIENTS = 10_000;

function rateLimiter(perMinute: number) {
  const windows = new Map<string, { start: number; count: number }>(); // insertion order: oldest window first
  return (ip: string): boolean => {
    const now = Date.now();
    if (windows.size >= MAX_CLIENTS) {
      for (const [k, w] of windows) if (now - w.start >= 60_000) windows.delete(k);
      // Still full: drop the oldest windows rather than grow without bound.
      for (const k of windows.keys()) if (windows.size >= MAX_CLIENTS) windows.delete(k); else break;
    }
    const w = windows.get(ip);
    if (!w || now - w.start >= 60_000) {
      windows.delete(ip); // re-insert at the end, keeping the map ordered by window start
      windows.set(ip, { start: now, count: 1 });
      return true;
    }
    return ++w.count <= perMinute;
  };
}

const json = (res: ServerResponse, status: number, body: unknown) =>
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
const rpcError = (res: ServerResponse, status: number, code: number, message: string) =>
  json(res, status, { jsonrpc: "2.0", error: { code, message }, id: null });

export function createHttpServer(o: HttpOptions): Server {
  const allow = rateLimiter(o.perMinute ?? 120);
  const max = o.maxBodyBytes ?? 64 * 1024;
  const log = o.log ?? ((l: string) => console.log(l));

  const server = createNodeServer(async (req, res) => {
    const started = performance.now();
    const path = new URL(req.url ?? "/", "http://x").pathname;
    const header = o.clientIpHeader && req.headers[o.clientIpHeader];
    const entries = typeof header === "string" ? header.split(",").map((e) => e.trim()).filter(Boolean) : [];
    const ip = entries.at(-(o.trustedHops ?? 1)) || req.socket.remoteAddress || "?";
    if (!allow(ip)) return rpcError(res.setHeader("retry-after", "60"), 429, -32000, "Too many requests; try again in a minute.");

    if (path === "/health") {
      if (req.method !== "GET") return json(res, 405, { error: "GET only" });
      return json(res, 200, { ok: true, version: o.version, snapshot: o.store().builtAt() ?? null });
    }
    if (path !== "/mcp") return json(res, 404, { error: "Not found. The MCP endpoint is /mcp." });
    // Stateless: no server-initiated stream (GET) and no session to end (DELETE).
    if (req.method !== "POST") return rpcError(res.setHeader("allow", "POST"), 405, -32000, "Method not allowed.");

    let body: unknown;
    try {
      body = JSON.parse(await readBody(req, max));
    } catch (e) {
      return e instanceof BodyTooLarge
        ? rpcError(res, 413, -32000, "Request too large.")
        : rpcError(res, 400, -32700, "Parse error.");
    }

    let why = "";
    res.on("finish", () => log(`${res.statusCode} ${describe(body)} ${Math.round(performance.now() - started)}ms${why && ` — ${why}`}`));
    const mcp = createServer(o.store(), o.version);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      transport.close();
      mcp.close();
    });
    try {
      await mcp.connect(transport);
      const onerror = transport.onerror; // set by connect
      transport.onerror = (e) => {
        why = reason(e);
        onerror?.(e);
      };
      await transport.handleRequest(req, res, body);
    } catch (e) {
      console.error(`pt-tax-mcp: ${(e as Error).message}`);
      if (!res.headersSent) rpcError(res, 500, -32603, "Internal error.");
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  return server;
}
