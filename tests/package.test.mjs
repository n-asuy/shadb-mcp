import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createHandler } from "../src/server.mjs";

const read = path => readFileSync(path, "utf8");
const manifest = path => JSON.parse(read(path));
const pkg = manifest("package.json");

test("package, registry, Gemini and local server agree", async () => {
  const registry = manifest("server.json");
  const gemini = manifest("gemini-extension.json");
  const { result } = await createHandler({})({ jsonrpc: "2.0", method: "initialize", id: 0 });
  assert.deepEqual(result.serverInfo, { name: pkg.name, version: pkg.version });
  assert.equal(pkg.version, "0.1.0");
  assert.equal(pkg.mcpName, registry.name);
  assert.equal(registry.version, pkg.version);
  assert.equal(gemini.name, pkg.name);
  assert.equal(gemini.version, pkg.version);
  assert.equal(gemini.description, registry.description);
  assert.ok(registry.description.length <= 100);
  assert.equal(pkg.repository.url, "git+" + registry.repository.url + ".git");
  assert.deepEqual(registry.remotes, [{ type: "streamable-http", url: "https://shadb.com/mcp" }]);
  assert.equal(gemini.mcpServers.shadb.args[0], "${extensionPath}/bin/shadb-mcp.mjs");
  assert.deepEqual(manifest("glama.json").maintainers, ["n-asuy"]);
  assert.match(read("smithery.yaml"), /SHADB_API_KEY: config.apiKey/);
  assert.match(read("Dockerfile"), /USER node\nENTRYPOINT \["node", "bin\/shadb-mcp.mjs"\]/);
  assert.equal(pkg.dependencies, undefined);
  assert.ok(statSync(pkg.bin[pkg.name]).mode & 0o111);
  for (const [, json] of read("README.md").matchAll(/```json\n([\s\S]+?)\n```/g)) JSON.parse(json);
});

test("mcp-publisher validate", t => {
  const path = "/opt/homebrew/bin/mcp-publisher";
  const run = spawnSync(existsSync(path) ? path : "mcp-publisher", ["validate"], { encoding: "utf8" });
  if (run.error?.code === "ENOENT") return t.skip("Install mcp-publisher for registry validation");
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else yield path;
  }
}

test("all public files exclude internal email domains and em dashes", () => {
  for (const path of files(".")) assert.doesNotMatch(read(path), /\u2014|@(?:skunc|curino)/i, path);
});

test("standalone npm pack includes only the runtime and public metadata", () => {
  const cwd = mkdtempSync(join(tmpdir(), "shadb-pack-"));
  for (const path of files(".")) cpSync(path, join(cwd, path));
  const pack = spawnSync("npm", ["pack", "--dry-run", "--json"], { cwd, encoding: "utf8" });
  assert.equal(pack.status, 0, pack.stderr);
  const [tarball] = JSON.parse(pack.stdout);
  assert.deepEqual(tarball.files.map(file => file.path).sort(), [
    "LICENSE", "README.md", "bin/shadb-mcp.mjs", "gemini-extension.json",
    "package.json", "server.json", "src/server.mjs", "src/stdio.mjs",
  ]);
});
