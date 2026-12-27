const versions = ["2024-11-05", "2025-03-26", "2025-06-18"];
const latest = versions.at(-1);
const annotations = {
  readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true,
};
const numberPattern = /^(?:https:\/\/shadb\.com\/company\/)?([0-9]{13})$/;
const limit = { type: "integer", minimum: 1, maximum: 50, default: 20 };
const tools = [
  {
    name: "search_companies",
    description: "Search Japanese corporations by name, address, securities code or corporate number. Results include https://shadb.com/company/<corporateNumber> links.",
    annotations,
    inputSchema: {
      type: "object", additionalProperties: false, required: ["query"],
      properties: { query: { type: "string", pattern: "\\S", minLength: 1 }, limit },
    },
  },
  {
    name: "get_company",
    description: "Verify a Japanese corporation using its 13-digit corporate number or ShaDB company URL.",
    annotations,
    inputSchema: {
      type: "object", additionalProperties: false, required: ["corporateNumber"],
      properties: { corporateNumber: { type: "string", pattern: numberPattern.source } },
    },
  },
];

function normalizeNumber(value) {
  if (typeof value !== "string") return;
  const digits = numberPattern.exec(value.trim())?.[1];
  if (!digits) return;
  // The rightmost base digit has weight 1. The leading digit is the check digit.
  let sum = 0;
  for (let i = 12; i > 0; i--) sum += Number(digits[i]) * (i % 2 ? 2 : 1);
  if (Number(digits[0]) === 9 - sum % 9) return digits;
}

const object = value => value !== null && typeof value === "object" && !Array.isArray(value);

function validate(tool, args) {
  if (!object(args) || Object.keys(args).some(k => !Object.hasOwn(tool.inputSchema.properties, k))) return;
  if (tool.name === "get_company") {
    const corporateNumber = normalizeNumber(args.corporateNumber);
    if (corporateNumber) return { corporateNumber };
    return;
  }
  const { query, limit: count = limit.default } = args;
  if (typeof query !== "string" || !query.trim()) return;
  if (!Number.isInteger(count) || count < limit.minimum || count > limit.maximum) return;
  return { query: query.trim(), limit: count };
}

function endpoint(value = "https://shadb.com/mcp") {
  if (!/^(?:https:\/\/[^/]|http:\/\/(?:127\.0\.0\.1|localhost)(?=[:/?#]|$))/i.test(value)) return;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash) return;
    if (url.protocol === "https:" || ["127.0.0.1", "localhost"].includes(url.hostname)) return url;
  } catch {
    return;
  }
}

const failure = text => ({ isError: true, content: [{ type: "text", text }] });

async function forward(env, id, name, args) {
  const key = env.SHADB_API_KEY?.trim();
  if (!key) return failure("SHADB_API_KEY is required to run ShaDB tools. Register for a free API key at https://shadb.com/account/billing and set SHADB_API_KEY.");
  const url = endpoint(env.SHADB_MCP_URL);
  if (!url) return failure("Invalid SHADB_MCP_URL. Use HTTPS or a local HTTP test endpoint.");
  try {
    const response = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": latest,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 401) return failure("ShaDB authentication failed (401). Check SHADB_API_KEY.");
      if (response.status === 429) return failure("ShaDB rate limit reached (429). Try again later.");
      return failure("ShaDB request failed (HTTP " + response.status + "). Try again later.");
    }
    const data = await response.json();
    // Never expose upstream diagnostics or credentials echoed inside a tool result.
    const encodedKey = JSON.stringify(key).slice(1, -1);
    if (data?.error || !object(data?.result) || JSON.stringify(data.result).includes(encodedKey)) {
      return failure("ShaDB returned an invalid or unsafe tool response.");
    }
    return data.result;
  } catch (error) {
    return failure(error.name === "TimeoutError" ? "ShaDB timed out after 15 seconds." : "Unable to read a response from ShaDB.");
  }
}

export const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
const invalidRequest = () => rpcError(null, -32600, "Invalid request");

async function single(request, env) {
  if (!object(request) || request.jsonrpc !== "2.0" || typeof request.method !== "string" ||
      (request.id != null && !["number", "string"].includes(typeof request.id))) return invalidRequest();
  const { id, method, params = {} } = request;
  if (id === undefined) return;
  const reply = result => ({ jsonrpc: "2.0", id, result });
  const invalid = () => rpcError(id, -32602, "Invalid params");
  if (!object(params)) return invalid();
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : latest,
        capabilities: { tools: {} }, serverInfo: { name: "shadb-mcp", version: "0.1.0" },
      });
    case "notifications/initialized":
    case "ping": return reply({});
    case "tools/list": return reply({ tools });
    case "tools/call": {
      const tool = tools.find(entry => entry.name === params.name);
      if (!tool) return invalid();
      const args = validate(tool, params.arguments);
      if (!args) return invalid();
      return reply(await forward(env, id, tool.name, args));
    }
    default: return rpcError(id, -32601, "Method not found");
  }
}

export function createHandler(env = process.env) {
  return async request => {
    if (!Array.isArray(request)) return single(request, env);
    if (!request.length || request.length > 20) return invalidRequest();
    const replies = await Promise.all(request.map(item => single(item, env)));
    if (replies.some(Boolean)) return replies.filter(Boolean);
  };
}
