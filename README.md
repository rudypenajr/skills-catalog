# Skills Catalog

A shared catalog where a developer publishes a reusable AI-assistant **skill** once, and
another developer's **AI assistant** discovers and retrieves it — intact and versioned —
with no manual file handoff. Access is an **MCP server**, so any MCP-capable assistant
(Claude Desktop, Cursor, …) can reach it on natural-language intent.

## Requirements
- Node ≥ 20

## Install
```bash
npm install
npm test          # run the full suite (30 tests: unit + round-trip integrity)
npm run typecheck
```

## Run (standalone, for a quick look)
```bash
npm start         # starts the MCP server on stdio; a client will spawn it for you
```
On its own it waits for a client on stdin — that's expected, not a hang. See
`scripts/smoke.md` for the exact command to poke the handshake by hand.

## Wire it to an AI assistant
Add this server to your MCP client config (example for a stdio client):
```json
{
  "mcpServers": {
    "skills-catalog": {
      "command": "npx",
      "args": ["tsx", "ABSOLUTE/PATH/TO/skills-catalog/src/index.ts"],
      "env": { "CATALOG_DIR": "ABSOLUTE/PATH/TO/skills-catalog/catalog-data" }
    }
  }
}
```
Restart the client; `skills-catalog` and its 4 tools appear.

## The demo (walks UC-01 → UC-04)
1. **Publish (UC-01).** Ask your assistant: *"Publish this skill"* and paste the contents of
   `examples/release-note-draft.SKILL.md`. → it calls `publish_skill`; you get v1.
2. **Discover (UC-02).** Ask: *"Is there a skill for writing release notes?"*
   → `search_skills` returns `release-note-draft` with its description.
3. **Retrieve (UC-03).** Ask: *"Get me the release-note-draft skill."*
   → `get_skill` returns it complete and unchanged (the raw `SKILL.md` bytes plus
   supporting files and their recorded checksums).
4. **Version (UC-04).** Publish `examples/release-note-draft.SKILL.md` again with any change
   to the description, then ask: *"What versions of release-note-draft exist?"*
   → `list_skill_versions` shows v1 and v2, latest v2; `get_skill` with `version: 1` still
   returns the original.

## How it works
- **Access layer** — `src/mcp/` — 4 MCP tools (`publish_skill`, `search_skills`,
  `get_skill`, `list_skill_versions`). Thin; no business logic.
- **Core** — `src/core/` — validation, append-only versioned store, keyword search,
  SHA-256 integrity. Knows nothing about MCP.
- **Storage** — `catalog-data/skills/<name>/v<N>/` with a `latest.json` pointer. Writes
  are staged then atomically renamed; `latest.json` flips last → no partial publish.

## Design decisions (the short version)
- **MCP over stdio** — the PRD's thesis is assistant-mediated access; MCP is its native
  idiom and stdio keeps the whole thing self-contained (no ports, no network).
- **Append-only versioning** — satisfies "prior versions retained / nothing silently
  overwritten." An "update" is a new immutable version; there is no update-in-place and no
  delete. (This is why it's Create+Read+Search, not CRUD.)
- **Filesystem, not a DB** — zero external services; the reviewer can `ls catalog-data/`.
- **Keyword search** — fully satisfies FR-02; semantic search is a named Phase-2 upgrade.
- **Integrity is tested, not asserted** — `test/roundtrip.test.ts` publishes then retrieves
  and compares byte-for-byte + checksum. `get_skill` returns the raw stored `SKILL.md` bytes
  (not a re-serialized copy) alongside the checksums recorded at publish time.
- **Safe by construction on publish** — supporting-file paths are validated *before any
  write*: absolute paths and traversal (`../`) are rejected, so a publish can never escape
  the catalog directory. Combined with staged-then-renamed writes, a rejected or failed
  publish leaves nothing partial on disk.

## Deliberately out of scope (per PRD §8)
Auth/access control and de-duplication. Assumed a trusted developer set.

## Phase 2 (the open question, Q1)
Going from a **local** catalog to a **shared, multi-machine** one is a transport + storage
swap, not a redesign — because the core is MCP-agnostic: run the server with an **HTTP MCP
transport** and back the store with a shared service, add an **auth gate at the access
boundary**, and grow search to embeddings. Multi-assistant distribution (rendering a skill
into Kiro/other formats) and an install/update lifecycle are the larger frontier.
