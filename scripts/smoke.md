# Manual MCP Server Smoke Check

## Purpose

Verify that the skills-catalog MCP server starts and correctly speaks the MCP handshake protocol over stdio. This manual check tests end-to-end process startup and protocol negotiation — the one aspect that unit tests of the underlying `do*` helpers do not cover.

## Running the Smoke Check

From the repository root, run:

```bash
printf '%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke","version":"0"}}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
  | CATALOG_DIR=./catalog-data npx tsx src/index.ts &
SRV=$!; sleep 8; kill $SRV 2>/dev/null; wait $SRV 2>/dev/null
```

**Why this form?** macOS does not include GNU `timeout` by default. This script uses background process management (`&`, `kill`) to send two JSON-RPC messages and cleanly shut down the server after capturing its responses. The 8-second sleep allows the server time to process and flush output.

## Expected Output

On stdout (interleaved with npm registry `warn` lines on stderr, which are harmless):

1. An `initialize` result containing:
   - `"serverInfo":{"name":"skills-catalog","version":"0.1.0"}`
   - `"protocolVersion":"2024-11-05"` negotiated with the client
   - `"capabilities":{"tools":{"listChanged":true}}`

2. A `tools/list` result containing an array of four tools:
   - `publish_skill` — Publish a skill (SKILL.md + optional files) to the catalog
   - `search_skills` — Find skills matching a natural-language query
   - `get_skill` — Retrieve a published skill by name and optional version
   - `list_skill_versions` — List the version history of a skill

Example (formatted; actual output is one JSON line per message):

```json
{"result":{"protocolVersion":"2024-11-05","capabilities":{"tools":{"listChanged":true}},"serverInfo":{"name":"skills-catalog","version":"0.1.0"}},"jsonrpc":"2.0","id":1}
{"result":{"tools":[{"name":"publish_skill",...},{"name":"search_skills",...},{"name":"get_skill",...},{"name":"list_skill_versions",...}]},"jsonrpc":"2.0","id":2}
```

If the output contains any `ERROR` or `error` fields, or if the process exits with a non-zero code, the server did not start correctly.

## Note on MCP Clients

In normal operation, real MCP clients (Claude Desktop, Cursor, or other Claude integrations) automatically perform this handshake when spawning the server. You do not normally run this by hand; this script exists only to allow manual verification during development or debugging.
