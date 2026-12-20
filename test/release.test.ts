import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const json = (path: string) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

test("the npm package, MCP Registry entry and Claude Code plugin name the same version", () => {
  const pkg = json("package.json");
  const server = json("server.json");
  const plugin = json("plugins/pt-tax-mcp/.claude-plugin/plugin.json");
  const mcp = json("plugins/pt-tax-mcp/.mcp.json");
  assert.equal(server.name, pkg.mcpName);
  assert.equal(server.version, pkg.version);
  assert.equal(server.packages[0].version, pkg.version);
  assert.equal(plugin.version, pkg.version);
  assert.deepEqual(mcp.mcpServers["pt-tax"].args, ["-y", `${pkg.name}@${pkg.version}`]);
});
