# ShaDB MCP

[![n-asuy/shadb-mcp MCP server](https://glama.ai/mcp/servers/n-asuy/shadb-mcp/badges/score.svg)](https://glama.ai/mcp/servers/n-asuy/shadb-mcp)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-n-asuy-shadb-mcp-20163c5a/badge.svg)](https://www.tensorblock.co/mcp/servers/github-n-asuy-shadb-mcp-20163c5a)


Search and verify 5.83 million Japanese corporations on [ShaDB](https://shadb.com). Records draw on the National Tax Agency's Corporate Number Publication Site, gBizINFO and EDINET securities filings. Both tools are read-only.

[Connection guide](https://shadb.com/connect) · [Glama connector](https://glama.ai/mcp/connectors/com.shadb/shadb-mcp)

## Try a lookup

1. [Register for a free API key](https://shadb.com/account/billing). Make it available as `SHADB_API_KEY` to your client through your secret manager. Keep it out of shared configuration and version control.
2. Choose **one** configuration below. Remote Streamable HTTP sends a Bearer token to `https://shadb.com/mcp`. Local stdio runs `npx -y github:n-asuy/shadb-mcp` with Node.js 20+, npm and Git. The server has no runtime dependencies. It can initialize and list tools offline after installation. Only tool calls need the key and a network connection.
3. Ask “Find トヨタ自動車株式会社, verify its corporate number and cite its ShaDB page.”

| Tool | Example arguments | Result |
| --- | --- | --- |
| `search_companies` | `{"query":"トヨタ自動車","limit":5}` | Matches by name, address, securities code or 13-digit corporate number with ShaDB company links. Limit is 1 to 50, default 20. |
| `get_company` | `{"corporateNumber":"https://shadb.com/company/1180301018771"}` | A company record. The local server also accepts `"1180301018771"` and checks the Mod-9 digit before sending the number. |

## Claude Code

Remote, using [Claude Code environment variable expansion](https://code.claude.com/docs/en/mcp) in a project `.mcp.json` file

```json
{
  "mcpServers": {
    "shadb": {
      "type": "http",
      "url": "https://shadb.com/mcp",
      "headers": { "Authorization": "Bearer ${SHADB_API_KEY}" }
    }
  }
}
```

Local, from a shell with the key exported

```sh
claude mcp add --transport stdio shadb -- npx -y github:n-asuy/shadb-mcp
```

## Claude Desktop

Merge one example into `claude_desktop_config.json` and restart. Replace `YOUR_API_KEY` only in your private settings.

Remote via the optional third-party [mcp-remote bridge](https://github.com/punkpeye/mcp-remote), which attaches the Bearer header

```json
{
  "mcpServers": {
    "shadb": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://shadb.com/mcp", "--header", "Authorization:Bearer ${SHADB_API_KEY}"],
      "env": { "SHADB_API_KEY": "YOUR_API_KEY" }
    }
  }
}
```

Local

```json
{
  "mcpServers": {
    "shadb": {
      "command": "npx",
      "args": ["-y", "github:n-asuy/shadb-mcp"],
      "env": { "SHADB_API_KEY": "YOUR_API_KEY" }
    }
  }
}
```

## Cursor

Use one entry in `~/.cursor/mcp.json` or `.cursor/mcp.json`. Launch Cursor with the key in its environment.

Remote

```json
{
  "mcpServers": {
    "shadb": {
      "url": "https://shadb.com/mcp",
      "headers": { "Authorization": "Bearer ${env:SHADB_API_KEY}" }
    }
  }
}
```

Local

```json
{
  "mcpServers": {
    "shadb": {
      "command": "npx",
      "args": ["-y", "github:n-asuy/shadb-mcp"],
      "env": { "SHADB_API_KEY": "${env:SHADB_API_KEY}" }
    }
  }
}
```

## VS Code

Use one [server configuration](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) in `.vscode/mcp.json`. Start VS Code with the key in its environment.

Remote

```json
{
  "servers": {
    "shadb": {
      "type": "http",
      "url": "https://shadb.com/mcp",
      "headers": { "Authorization": "Bearer ${env:SHADB_API_KEY}" }
    }
  }
}
```

Local

```json
{
  "servers": {
    "shadb": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "github:n-asuy/shadb-mcp"],
      "env": { "SHADB_API_KEY": "${env:SHADB_API_KEY}" }
    }
  }
}
```

## Gemini CLI

Remote in [Gemini CLI settings](https://geminicli.com/docs/tools/mcp-server/) at `~/.gemini/settings.json`

```json
{
  "mcpServers": {
    "shadb": {
      "httpUrl": "https://shadb.com/mcp",
      "headers": { "Authorization": "Bearer $SHADB_API_KEY" }
    }
  }
}
```

Local extension

```sh
gemini extensions install https://github.com/n-asuy/shadb-mcp
```

If your client filters inherited keys, use this local entry in `~/.gemini/settings.json` instead of the extension.

```json
{
  "mcpServers": {
    "shadb": {
      "command": "npx",
      "args": ["-y", "github:n-asuy/shadb-mcp"],
      "env": { "SHADB_API_KEY": "$SHADB_API_KEY" }
    }
  }
}
```

## Local development

Run `npm start` for stdio and `npm test` for tests. The registry validation test uses `mcp-publisher` when installed. HTTP tool tests use local mocks.

Leave `SHADB_MCP_URL` unset for ShaDB. Only override it with a trusted HTTPS endpoint because it receives your key and queries. HTTP is allowed for tests on localhost and 127.0.0.1 only. Requests time out after 15 seconds.

[MIT license](LICENSE)
