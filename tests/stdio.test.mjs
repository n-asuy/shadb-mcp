import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { serve } from "../src/stdio.mjs";

const body = JSON.stringify({ jsonrpc: "2.0", id: "東京", method: "ping" });
const result = JSON.stringify({ jsonrpc: "2.0", id: "東京", result: {} });
const frame = json => "Content-Length: " + Buffer.byteLength(json) + "\r\n\r\n" + json;
const line = json => json + "\n";

for (const format of [line, frame]) {
  test("CLI round trip with " + format.name, () => {
    const child = spawnSync(process.execPath, ["bin/shadb-mcp.mjs"], {
      input: format(body).repeat(2), encoding: "utf8", env: { SHADB_API_KEY: "" },
    });
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout, format(result).repeat(2));
  });

  test("one byte per chunk with " + format.name, async () => {
    let output = "";
    const chunks = Array.from(Buffer.from(format(body)), byte => Buffer.from([byte]));
    await serve(chunks, { write(value) { output += value; return true; } });
    assert.equal(output, format(result));
  });
}

test("recover after malformed input and switch framing", async () => {
  let output = "";
  await serve([Buffer.from("bad\n" + frame(body))], { write(value) { output += value; return true; } });
  const [error, rest] = output.split(/\n(?=Content-Length)/);
  assert.equal(JSON.parse(error).error.code, -32700);
  assert.equal(rest, frame(result));
});
