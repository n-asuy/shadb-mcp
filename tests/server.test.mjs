import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { createHandler } from "../src/server.mjs";

const rpc = (method, params, id = 1) => ({ jsonrpc: "2.0", method, params, id });
const call = (name, args) => rpc("tools/call", { name, arguments: args });
const search = args => call("search_companies", args);
const get = corporateNumber => call("get_company", { corporateNumber });
const offline = createHandler({});
const initialized = { jsonrpc: "2.0", method: "notifications/initialized" };
const number = "1180301018771";
const company = "https://shadb.com/company/" + number;

test("local discovery and protocol negotiation need no credentials or fetch", async t => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail());
  for (const protocolVersion of ["2024-11-05", "2025-03-26", "2025-06-18"]) {
    const { result } = await offline(rpc("initialize", { protocolVersion }));
    assert.equal(result.protocolVersion, protocolVersion);
    assert.deepEqual(result.capabilities, { tools: {} });
  }
  assert.equal(await offline(initialized), undefined);
  assert.deepEqual((await offline(rpc("ping"))).result, {});
  const { tools } = (await offline(rpc("tools/list"))).result;
  assert.deepEqual(tools.map(t => t.name), ["search_companies", "get_company"]);
  for (const tool of tools) {
    assert.deepEqual(tool.annotations, {
      readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true,
    });
  }
  for (const req of [get(number), search({ query: "東京" })]) {
    assert.deepEqual((await offline(req)).result, {
      isError: true, content: [{ type: "text", text: "SHADB_API_KEY is required to run ShaDB tools. Register for a free API key at https://shadb.com/account/billing and set SHADB_API_KEY." }],
    });
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("batch limits, notifications and invalid requests", async () => {
  const batch = Array.from({ length: 20 }, (_, i) => rpc("ping", {}, i));
  assert.deepEqual((await offline(batch)).map(r => r.id), batch.map(r => r.id));
  assert.equal(await offline([initialized]), undefined);
  assert.equal((await offline([initialized, rpc("ping")])).length, 1);
  for (const invalid of [[], [...batch, initialized], null, {}]) {
    assert.equal((await offline(invalid)).error.code, -32600);
  }
  assert.equal((await offline(rpc("unknown"))).error.code, -32601);
});

test("invalid search arguments and Mod-9 failures never reach fetch", async t => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail());
  const handle = createHandler({ SHADB_API_KEY: "test-only" });
  for (const req of [
    ...[{}, null, [], { query: "  " }, { query: 42 }, { query: "x", extra: 1 }].map(search),
    ...[0, 51, 1.5, null, "20"].map(limit => search({ query: "x", limit })),
    ...[Number(number), "2180301018771", "0000000000000", "123", company + "?x", company.replace("shadb.com", "example.org")].map(get),
    call("delete_company", {}),
  ]) {
    assert.deepEqual((await handle(req)).error, { code: -32602, message: "Invalid params" });
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("unsafe endpoints are rejected before fetch", async t => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail());
  for (const SHADB_MCP_URL of ["http://shadb.com", "http://localhost.example.com", "http://127.1",
    "http://127.0.0.1@evil.com", "https://user:pass@example.org", "file:///tmp", "ftp://localhost"]) {
    const handle = createHandler({ SHADB_API_KEY: "test-only", SHADB_MCP_URL });
    assert.match((await handle(get(number))).result.content[0].text, /SHADB_MCP_URL/);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("HTTPS default, localhost override and timeout signal", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ result: { content: [] } }));
  for (const SHADB_MCP_URL of [undefined, "http://localhost:1234/mcp"]) {
    await createHandler({ SHADB_API_KEY: "test-only", SHADB_MCP_URL })(get(number));
    const [url, options] = fetch.mock.calls.at(-1).arguments;
    assert.equal(url.href, SHADB_MCP_URL ?? "https://shadb.com/mcp");
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.redirect, "error");
  }
});

test("HTTP relay normalizes inputs, preserves results and suppresses secrets", async t => {
  const key = "mock-secret-123";
  const expected = { content: [{ type: "text", text: company }], structuredContent: { corporateNumber: number } };
  let status = 200;
  let payload = { result: expected };
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, headers: req.headers, url: req.url, body: JSON.parse(body) });
    res.writeHead(status, { "Content-Type": "application/json", Location: "/redirect" });
    res.end(JSON.stringify(payload));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const handle = createHandler({
    SHADB_API_KEY: key, SHADB_MCP_URL: "http://127.0.0.1:" + server.address().port + "/mcp",
  });
  for (const [req, normalized] of [
    [get(company), get(number)], [get("9000000000000"), get("9000000000000")],
    [search({ query: " 東京 " }), search({ query: "東京", limit: 20 })],
    ...[1, 50].map(limit => Array(2).fill(search({ query: "7203", limit }))),
  ]) {
    assert.deepEqual((await handle(req)).result, expected);
    const { method, headers, url, body } = requests.at(-1);
    assert.equal(method, "POST");
    assert.equal(url, "/mcp");
    assert.equal(headers.authorization, "Bearer " + key);
    assert.equal(headers["mcp-protocol-version"], "2025-06-18");
    assert.equal(headers["content-type"], "application/json");
    assert.deepEqual(body, normalized);
  }
  const diagnostic = { error: { message: key } };
  const echo = { result: { content: [{ type: "text", text: key }] } };
  for (const [code, response] of [
    [401, diagnostic], [429, diagnostic], [503, diagnostic], [307, diagnostic],
    [200, diagnostic], [200, echo],
  ]) {
    status = code;
    payload = response;
    const before = requests.length;
    const reply = await handle(get(number));
    assert.equal(requests.length, before + 1);
    assert.equal(reply.result.isError, true);
    assert.ok(!JSON.stringify(reply).includes(key));
    if (code >= 400) assert.ok(reply.result.content[0].text.includes(String(code)));
  }
});
