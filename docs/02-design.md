# Skills Catalog — Design Document

> *How* we build what `01-requirements-outline.md` specifies. Stack and every
> technical choice justified against the PRD's two governing constraints:
> **~4 hours** and **runs on a reviewer's machine from a short README**.

---

## 1. Guiding principle

The PRD grades **thinking over volume**. So every decision below optimizes for:
*the smallest coherent system that fully satisfies FR-01→FR-04 and all three NFRs,
with each choice defensible in one sentence.* Anything out of scope (auth, dedup,
semantic search) is **named and deferred**, never half-built.

---

## 2. Architecture — two layers

```
Developer 2's AI assistant (MCP client)
        │  natural-language intent → tool calls
        ▼
┌─────────────────────────────────────────────────────────┐
│  ACCESS LAYER — MCP server (TypeScript, @mcp SDK, stdio) │
│    publish_skill(manifest, files?)   → UC-01 / UC-04     │
│    search_skills(query)              → UC-02             │
│    get_skill(name, version?)         → UC-03             │
│    list_skill_versions(name)         → FR-04 history     │
└─────────────────────────────────────────────────────────┘
        │  thin, no business logic in the tool layer
        ▼
┌─────────────────────────────────────────────────────────┐
│  CATALOG CORE (plain TS, no MCP knowledge)                │
│    Validator · Store (append-only, versioned) · Search    │
└─────────────────────────────────────────────────────────┘
        │
        ▼
   Filesystem: ./catalog-data/   (git-ignored; created on first run)
```

**Separation of concerns is deliberate and graded:** the MCP layer only
translates protocol ⇄ core calls. The **core has no idea MCP exists** — it is
plain TypeScript functions over a store. This means (a) the core is unit-testable
without spinning up a protocol, and (b) if we later add an HTTP or CLI access
layer, the core is untouched — the same core logic is reused verbatim behind
whatever access layer calls it.

Once `get_skill` returns a manifest, it lands in the consumer's workspace and
**re-enters the native skill mechanism** (progressive disclosure). The catalog's
job ends at delivery — it is a *librarian*, not a runtime.

---

## 3. Stack

| Concern | Choice | Why (one sentence) |
|---|---|---|
| Language | **TypeScript (Node ≥ 20)** | Builder's primary stack; first-class MCP SDK; `npx tsx` runs sources with zero build step for the reviewer. |
| Access layer | **Official MCP SDK over stdio** | Native idiom for assistant-mediated access; stdio is how local MCP clients (Claude Desktop, Cursor) spawn a server — no network, no ports, maximally self-contained. |
| SDK line | **`@modelcontextprotocol/sdk` (v1.x), pinned** | Long-stable, most widely used; the tool API (`registerTool`, Zod `inputSchema`, `content`/`structuredContent`/`isError`) is identical to the v2 `@modelcontextprotocol/server` line, so this is reversible. Pin the exact version in `package.json`. |
| Schema/validation | **Zod** | The SDK derives the tool's JSON Schema *and* validates args from one Zod schema; we reuse the same schemas for manifest validation (FR-01 atomicity). |
| Storage | **Filesystem under `./catalog-data/`** | Zero external service → satisfies "runs from a README"; append-only dirs map 1:1 to the versioning model; trivially inspectable by the reviewer. |
| Tests | **`node:test` + `tsx`** | Stdlib test runner, no framework install; fast to write in the time-box. |

**Rejected, with reason (scope signal):** SQLite (adds a dep + schema migration
story for no P0 benefit over files); a web UI (PRD thesis is assistant-mediated,
a UI is volume); embeddings/TF-IDF search (Phase-2; keyword satisfies FR-02);
hand-rolling the MCP JSON-RPC (only worth it under a constrained deploy target
like a cold-start-sensitive Lambda, which this exercise is not).

---

## 4. The manifest (Skill format)

A skill = **one manifest** (`SKILL.md`) + **optional supporting files**.

`SKILL.md` = YAML frontmatter + markdown body (the ecosystem-native `SKILL.md`
shape, trimmed to the PRD's three required fields):

```markdown
---
name: release-note-draft
description: Draft release notes from a changelog in the team's house style.
---

<instruction body — the actual reusable prompt/instructions>
```

- `name` — unique catalog identity + version key. Constrained to a slug
  (`^[a-z0-9][a-z0-9-]*$`) so it is safe as a directory name.
- `description` — the one line `search_skills` matches against and returns.
- **body** — everything after frontmatter; must be non-empty.

Supporting files travel as `{ path, contentBase64 }` pairs so the tool boundary
stays JSON-clean and binary-safe.

---

## 5. Storage model — append-only, versioned (FR-04)

```
catalog-data/
  skills/
    release-note-draft/
      v1/
        SKILL.md
        files/template.md
        manifest.json        # {name, description, version, createdAt, checksums}
      v2/
        SKILL.md
        files/template.md
        manifest.json
      latest.json            # { "latest": 2 }   ← pointer, the only mutable file
```

- **Publish of a new name** → create `v1/`.
- **Publish of an existing name** → create `v(N+1)/`, update `latest.json`.
  Prior versions are **never touched** → "nothing silently overwritten" (D2).
- **History** (`list_skill_versions`) = list the `vN/` dirs + their `createdAt`.
- **Retrieve** defaults to `latest`; an explicit `version` fetches an earlier one.
- Writes are **staged in a temp dir and atomically renamed** into place, so a
  crash mid-publish can never leave a partial `vN/` the store would read (FR-01:
  "nothing partial is stored"). `latest.json` flips **last**, only after the new
  version dir is fully in place.

Immutability is the mechanism that *guarantees* the **Consistency NFR**: a
version dir, once written, is read-only by convention and content-checksummed.

---

## 6. Integrity — proving "complete and unchanged" (Consistency NFR)

- On publish, compute a **SHA-256 per file** (manifest body + each supporting
  file) and record them in `manifest.json`.
- `get_skill` returns the content **and** its recorded checksums.
- Ships with a tiny **round-trip test** (`publish → get → re-hash → compare`) so
  the reviewer's stated check ("publish then retrieve; compare against the
  original") is automated, not manual. This is the NFR made executable.

---

## 7. Validation — atomic (FR-01)

A single Zod schema validates `{ name, description, body }` **before any write**:

- Missing/empty `name`, `description`, or `body` → reject with a specific message
  (which field, why). **No directory is created.**
- Invalid `name` slug → reject.
- On a version publish, the *same* gate runs; a malformed update is rejected and
  existing versions are untouched (FR-04 exception clause).

Reject-before-write + stage-and-rename = the "nothing partial is stored"
guarantee holds even under a crash.

---

## 8. Search — keyword over name + description (FR-02)

- Tokenize the query; case-insensitive substring/term match over each skill's
  `name` + `description` (latest version only).
- Rank by naive overlap (count of matched terms); return `[{name, description}]`.
- **Empty result → explicit "no matching skills found"** (FR-02 exception), which
  the tool surfaces as readable text the assistant relays verbatim.
- **Deferred, named:** semantic/embedding search. Keyword fully satisfies FR-02's
  acceptance criteria; the natural progression (keyword → TF-IDF → embeddings)
  makes this the right first rung without over-building.

---

## 9. MCP tool surface (the access layer)

Each tool: Zod `inputSchema`, returns **both** a human `text` summary and machine
`structuredContent`, uses `isError: true` for recoverable failures (not-found,
validation) so the assistant can relay them cleanly.

| Tool | Input | Returns | FR / UC |
|---|---|---|---|
| `publish_skill` | `{ skillMarkdown: string, files?: {path, contentBase64}[] }` | `{ name, version, created }` or `isError` w/ reason | FR-01, FR-04 / UC-01, UC-04 |
| `search_skills` | `{ query: string }` | `{ matches: [{name, description}] }` + text; empty → "none found" | FR-02 / UC-02 |
| `get_skill` | `{ name: string, version?: number }` | `{ name, version, skillMarkdown, files[], checksums }` or not-found | FR-03 / UC-03 |
| `list_skill_versions` | `{ name: string }` | `{ name, versions: [{version, createdAt}], latest }` | FR-04 (history visible) |

Reference shape (SDK v1.x):

```typescript
server.registerTool(
  "get_skill",
  {
    description: "Retrieve a published skill by name (latest by default), complete and unchanged.",
    inputSchema: z.object({
      name: z.string().describe("The skill's unique name, e.g. release-note-draft"),
      version: z.number().int().positive().optional().describe("Specific version; omit for latest"),
    }),
  },
  async ({ name, version }) => {
    const result = catalog.getSkill(name, version);      // ← core, MCP-agnostic
    if (!result) {
      return { content: [{ type: "text", text: `Skill "${name}" not found.` }], isError: true };
    }
    return {
      content: [{ type: "text", text: `Retrieved ${name} v${result.version}.` }],
      structuredContent: result,
    };
  }
);
```

---

## 10. Repository layout

```
skills-catalog/
  docs/           01-requirements-outline · 02-design · plans/
  src/
    core/         validator.ts · store.ts · checksum.ts · types.ts   (no MCP)
    mcp/          server.ts  (registerTool × 4 → thin calls into core)
    index.ts      entrypoint: build core, connect StdioServerTransport
  test/           store-*.test.ts · validator.test.ts · roundtrip.test.ts
  catalog-data/   (git-ignored, created on first run)
  README.md       install · run · wire to an assistant · the demo script
  package.json    pinned deps, scripts
```

---

## 11. How the two NFRs that aren't integrity are satisfied

- **Assistant-mediated access:** the server *is* an MCP server over stdio; the
  README shows registering it with a real MCP client (Claude Desktop / Cursor)
  and driving discover→retrieve in natural language. Not a curl demo.
- **Responsiveness:** everything is local filesystem + in-memory keyword scan over
  a small set; no network on the hot path. "Interactive" is free at this scale;
  we simply note it rather than engineer a number (PRD prescribes no SLO).

---

## 12. Out of scope — deferred, not forgotten (maps to PRD §8 + Phase 2 / Q1)

- **Auth / access control** — PRD §8, D3. Trusted-developer assumption holds.
- **De-duplication** — PRD §8.
- **Phase-2 candidates (named for Q1):** semantic discovery; a thin HTTP/CLI
  access layer alongside MCP; and the **multi-assistant distribution + install/
  update lifecycle** — rendering a skill into other assistants' native formats,
  versioned delivery, and enable/disable across tools.

---

## 13. Build order (fits the ~4h box)

1. **Core first, test-first:** `types` → `validator` (+test) → `store`
   append-only + atomic write (+test) → `search` (+test) → `roundtrip` integrity
   test. *This is the graded substance; it must be correct.*
2. **MCP layer:** 4 `registerTool`s as thin wrappers → `index.ts` stdio connect.
3. **README:** install, run, wire-to-assistant, and a copy-pasteable demo that
   walks UC-01→UC-04.
4. **Buffer:** polish error messages + the decision log in the README (the
   thinking-is-graded surface).
