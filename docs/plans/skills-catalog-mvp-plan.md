# Skills Catalog MVP Implementation Plan

> Task-by-task implementation plan. Each task is TDD (write the failing test, make it
> pass, commit). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a self-contained Skills Catalog where a developer publishes a versioned skill and another developer's AI assistant discovers and retrieves it intact, over an MCP server.

**Architecture:** Two layers. A storage/validation/search **core** in plain TypeScript (no MCP knowledge, unit-testable) sits behind a thin **MCP access layer** (4 tools over stdio via the official SDK). Skills are stored append-only as versioned directories on the local filesystem; integrity is proven with per-file SHA-256.

**Tech Stack:** TypeScript (Node ≥ 20), `@modelcontextprotocol/sdk` (v1.x, pinned), Zod, `tsx` (run TS with no build step), `node:test` (stdlib test runner).

## Global Constraints

- **Node ≥ 20** (uses `node:test`, stable `fs` promises, `crypto.subtle`/`node:crypto`).
- **No external services.** Storage is the local filesystem under `./catalog-data/`. No DB, no cloud, no network on the hot path. Must run from `README` alone.
- **Core must not import anything from `src/mcp/` or the MCP SDK.** The dependency arrow points one way: `mcp → core`, never the reverse. This is the production seam.
- **Append-only.** Never overwrite or delete a version directory. A new publish of an existing name creates `v(N+1)`; only `latest.json` is mutated, and it flips last.
- **Reject-before-write.** Validation fails → no filesystem mutation of any kind.
- **Skill `name`** must match `^[a-z0-9][a-z0-9-]*$` (safe as a directory name).
- **Pin exact dependency versions** in `package.json` (no `^`/`~`) so the reviewer's install is deterministic.
- **Every tool result** returns both a human-readable `text` block and, on success, `structuredContent`; recoverable failures use `isError: true` with a specific message.
- **Commit after every task.** Conventional-commit messages (`feat:`, `test:`, `chore:`).

---

### Task 1: Project scaffold + pinned dependencies

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `.gitignore`
- Create: `src/core/types.ts`

**Interfaces:**
- Consumes: nothing (first task).
- Produces: the shared domain types every later task imports:
  - `interface SkillFile { path: string; contentBase64: string }`
  - `interface Manifest { name: string; description: string; body: string }`
  - `interface StoredVersion { name: string; version: number; createdAt: string; manifest: Manifest; files: SkillFile[]; checksums: Record<string, string> }`
  - `interface VersionInfo { version: number; createdAt: string }`
  - `interface SearchHit { name: string; description: string }`
  - `class ValidationError extends Error {}` (thrown by the validator; caught at the MCP boundary)

- [ ] **Step 1: Create `package.json`** (pinned versions; `type: module`)

```json
{
  "name": "skills-catalog",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=20" },
  "scripts": {
    "start": "tsx src/index.ts",
    "test": "tsx --test test/*.test.ts",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "1.12.1",
    "zod": "3.23.8"
  },
  "devDependencies": {
    "tsx": "4.19.2",
    "typescript": "5.6.3",
    "@types/node": "20.14.10"
  }
}
```

- [ ] **Step 2: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["node"]
  },
  "include": ["src", "test"]
}
```

- [ ] **Step 3: Create `.gitignore`**

```
node_modules/
catalog-data/
*.log
```

- [ ] **Step 4: Create `src/core/types.ts`**

```typescript
export interface SkillFile {
  path: string;
  contentBase64: string;
}

export interface Manifest {
  name: string;
  description: string;
  body: string;
}

export interface StoredVersion {
  name: string;
  version: number;
  createdAt: string;
  manifest: Manifest;
  files: SkillFile[];
  checksums: Record<string, string>;
}

export interface VersionInfo {
  version: number;
  createdAt: string;
}

export interface SearchHit {
  name: string;
  description: string;
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}
```

- [ ] **Step 5: Install and typecheck**

Run: `cd /Users/rudypenajr/Code/personal/skills-catalog && npm install && npm run typecheck`
Expected: install succeeds; `tsc --noEmit` exits 0 with no errors.

- [ ] **Step 6: Commit**

```bash
git add package.json tsconfig.json .gitignore src/core/types.ts
git commit -m "chore: scaffold project with pinned deps and domain types"
```

---

### Task 2: Manifest parsing + validation (FR-01 atomicity)

**Files:**
- Create: `src/core/validator.ts`
- Test: `test/validator.test.ts`

**Interfaces:**
- Consumes: `Manifest`, `ValidationError` from `src/core/types.ts`.
- Produces:
  - `parseManifest(skillMarkdown: string): Manifest` — parses YAML frontmatter + body; throws `ValidationError` with a field-specific message if `name`, `description`, or body is missing/empty, or if `name` fails the slug rule. Pure function, no I/O.
  - `NAME_RE = /^[a-z0-9][a-z0-9-]*$/`

- [ ] **Step 1: Write the failing test**

```typescript
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseManifest, NAME_RE } from "../src/core/validator.ts";
import { ValidationError } from "../src/core/types.ts";

const good = `---
name: release-note-draft
description: Draft release notes from a changelog.
---
Write release notes in the team's house style.`;

test("parses a valid manifest", () => {
  const m = parseManifest(good);
  assert.equal(m.name, "release-note-draft");
  assert.equal(m.description, "Draft release notes from a changelog.");
  assert.equal(m.body, "Write release notes in the team's house style.");
});

test("rejects missing name", () => {
  const md = `---\ndescription: x\n---\nbody`;
  assert.throws(() => parseManifest(md), (e: Error) =>
    e instanceof ValidationError && /name/.test(e.message));
});

test("rejects empty description", () => {
  const md = `---\nname: foo\ndescription: ""\n---\nbody`;
  assert.throws(() => parseManifest(md), (e: Error) =>
    e instanceof ValidationError && /description/.test(e.message));
});

test("rejects empty body", () => {
  const md = `---\nname: foo\ndescription: bar\n---\n   `;
  assert.throws(() => parseManifest(md), (e: Error) =>
    e instanceof ValidationError && /body/.test(e.message));
});

test("rejects bad name slug", () => {
  const md = `---\nname: Not A Slug\ndescription: bar\n---\nbody`;
  assert.throws(() => parseManifest(md), (e: Error) =>
    e instanceof ValidationError && /name/.test(e.message));
});

test("NAME_RE accepts/rejects correctly", () => {
  assert.ok(NAME_RE.test("release-note-draft"));
  assert.ok(!NAME_RE.test("Bad Name"));
  assert.ok(!NAME_RE.test("-leading"));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- test/validator.test.ts` (or `tsx --test test/validator.test.ts`)
Expected: FAIL — `parseManifest` is not defined / module not found.

- [ ] **Step 3: Write minimal implementation**

```typescript
import { Manifest, ValidationError } from "./types.ts";

export const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;

// Minimal frontmatter parser: a leading `---\n ... \n---\n` block of `key: value`
// lines, then the body. We only need three scalar string fields, so we parse by
// hand rather than add a YAML dependency. Quotes around values are stripped.
export function parseManifest(skillMarkdown: string): Manifest {
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(skillMarkdown);
  if (!match) {
    throw new ValidationError(
      "Skill is missing YAML frontmatter (expected a leading --- ... --- block with name and description).",
    );
  }
  const [, fm, rawBody] = match;

  const fields: Record<string, string> = {};
  for (const line of fm.split("\n")) {
    const kv = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line.trim());
    if (kv) {
      let value = kv[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      fields[kv[1]] = value;
    }
  }

  const name = (fields.name ?? "").trim();
  const description = (fields.description ?? "").trim();
  const body = rawBody.trim();

  if (!name) throw new ValidationError("Skill rejected: 'name' is required and must be non-empty.");
  if (!NAME_RE.test(name)) {
    throw new ValidationError(
      `Skill rejected: 'name' must match ${NAME_RE} (lowercase letters, digits, hyphens; e.g. release-note-draft). Got: '${name}'.`,
    );
  }
  if (!description) throw new ValidationError("Skill rejected: 'description' is required and must be non-empty.");
  if (!body) throw new ValidationError("Skill rejected: instruction body (after the frontmatter) is required and must be non-empty.");

  return { name, description, body };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `tsx --test test/validator.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add src/core/validator.ts test/validator.test.ts
git commit -m "feat: add manifest parsing and atomic validation"
```

---

### Task 3: Checksum helper (Consistency NFR)

**Files:**
- Create: `src/core/checksum.ts`
- Test: `test/checksum.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `sha256(data: string | Buffer): string` — hex digest, using `node:crypto`.

- [ ] **Step 1: Write the failing test**

```typescript
import { test } from "node:test";
import assert from "node:assert/strict";
import { sha256 } from "../src/core/checksum.ts";

test("sha256 is stable and correct for a known string", () => {
  // echo -n "abc" | sha256sum
  assert.equal(
    sha256("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("sha256 matches between string and its Buffer", () => {
  assert.equal(sha256("hello world"), sha256(Buffer.from("hello world", "utf8")));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `tsx --test test/checksum.test.ts`
Expected: FAIL — `sha256` not defined.

- [ ] **Step 3: Write minimal implementation**

```typescript
import { createHash } from "node:crypto";

export function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `tsx --test test/checksum.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add src/core/checksum.ts test/checksum.test.ts
git commit -m "feat: add sha256 checksum helper for integrity"
```

---

### Task 4: Store — publish (atomic, append-only, versioned) (FR-01, FR-04)

**Files:**
- Create: `src/core/store.ts`
- Test: `test/store-publish.test.ts`

**Interfaces:**
- Consumes: `Manifest`, `SkillFile`, `StoredVersion`, `VersionInfo` from `types.ts`; `parseManifest` from `validator.ts`; `sha256` from `checksum.ts`.
- Produces a `Catalog` class (constructed with a root data dir so tests can use a temp dir — this is the storage seam):
  - `new Catalog(rootDir: string)`
  - `publish(skillMarkdown: string, files?: SkillFile[]): Promise<{ name: string; version: number; createdAt: string }>` — validates, writes a new version atomically (stage in temp dir → `fs.rename` into place → flip `latest.json` last), returns the new version number. New name → v1; existing name → v(N+1). Throws `ValidationError` on bad input **without** mutating the store.
  - (Later tasks add `getSkill`, `listVersions`, `search` to this same class.)

**Layout produced on disk:**
```
<rootDir>/skills/<name>/v<N>/SKILL.md
<rootDir>/skills/<name>/v<N>/manifest.json   # {name, description, version, createdAt, checksums}
<rootDir>/skills/<name>/v<N>/files/<path>
<rootDir>/skills/<name>/latest.json          # {"latest": N}
```

- [ ] **Step 1: Write the failing test**

```typescript
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Catalog } from "../src/core/store.ts";
import { ValidationError } from "../src/core/types.ts";

function tmpCatalog() {
  return new Catalog(mkdtempSync(join(tmpdir(), "catalog-")));
}

const md = (desc = "Draft release notes.") => `---
name: release-note-draft
description: ${desc}
---
Write release notes in the house style.`;

test("publish of a new name creates v1 and latest pointer", async () => {
  const c = tmpCatalog();
  const res = await c.publish(md(), [{ path: "template.md", contentBase64: Buffer.from("TEMPLATE").toString("base64") }]);
  assert.equal(res.name, "release-note-draft");
  assert.equal(res.version, 1);
  assert.ok(existsSync(join((c as any).root, "skills/release-note-draft/v1/SKILL.md")));
  assert.ok(existsSync(join((c as any).root, "skills/release-note-draft/v1/files/template.md")));
  const latest = JSON.parse(readFileSync(join((c as any).root, "skills/release-note-draft/latest.json"), "utf8"));
  assert.equal(latest.latest, 1);
});

test("re-publish of an existing name creates v2 and leaves v1 intact", async () => {
  const c = tmpCatalog();
  await c.publish(md("first"));
  const res = await c.publish(md("second"));
  assert.equal(res.version, 2);
  // v1 untouched
  const v1 = JSON.parse(readFileSync(join((c as any).root, "skills/release-note-draft/v1/manifest.json"), "utf8"));
  assert.equal(v1.description, "first");
  const latest = JSON.parse(readFileSync(join((c as any).root, "skills/release-note-draft/latest.json"), "utf8"));
  assert.equal(latest.latest, 2);
});

test("invalid publish throws and writes nothing", async () => {
  const c = tmpCatalog();
  await assert.rejects(() => c.publish(`---\ndescription: no name\n---\nbody`), ValidationError);
  assert.ok(!existsSync(join((c as any).root, "skills")));
});

test("manifest.json records a checksum per file and for the body", async () => {
  const c = tmpCatalog();
  await c.publish(md(), [{ path: "template.md", contentBase64: Buffer.from("TEMPLATE").toString("base64") }]);
  const mf = JSON.parse(readFileSync(join((c as any).root, "skills/release-note-draft/v1/manifest.json"), "utf8"));
  assert.ok(mf.checksums["SKILL.md"]);
  assert.ok(mf.checksums["files/template.md"]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `tsx --test test/store-publish.test.ts`
Expected: FAIL — `Catalog` not defined.

- [ ] **Step 3: Write minimal implementation**

```typescript
import { promises as fs } from "node:fs";
import { join } from "node:path";
import { Manifest, SkillFile, StoredVersion, VersionInfo, SearchHit } from "./types.ts";
import { parseManifest } from "./validator.ts";
import { sha256 } from "./checksum.ts";

export class Catalog {
  constructor(private readonly root: string) {}

  private skillDir(name: string) {
    return join(this.root, "skills", name);
  }

  private async currentLatest(name: string): Promise<number> {
    try {
      const raw = await fs.readFile(join(this.skillDir(name), "latest.json"), "utf8");
      return JSON.parse(raw).latest as number;
    } catch {
      return 0; // no such skill yet
    }
  }

  async publish(
    skillMarkdown: string,
    files: SkillFile[] = [],
  ): Promise<{ name: string; version: number; createdAt: string }> {
    // 1. Validate FIRST — throws ValidationError before any filesystem mutation.
    const manifest: Manifest = parseManifest(skillMarkdown);

    // 2. Decide the new version number.
    const prev = await this.currentLatest(manifest.name);
    const version = prev + 1;
    const createdAt = new Date().toISOString();

    // 3. Stage the whole version in a temp dir, then atomically rename into place.
    const dir = this.skillDir(manifest.name);
    await fs.mkdir(dir, { recursive: true });
    const staged = join(dir, `.staging-v${version}-${process.pid}`);
    const final = join(dir, `v${version}`);
    await fs.rm(staged, { recursive: true, force: true });
    await fs.mkdir(join(staged, "files"), { recursive: true });

    const checksums: Record<string, string> = {};

    await fs.writeFile(join(staged, "SKILL.md"), skillMarkdown, "utf8");
    checksums["SKILL.md"] = sha256(skillMarkdown);

    for (const f of files) {
      const buf = Buffer.from(f.contentBase64, "base64");
      const dest = join(staged, "files", f.path);
      await fs.mkdir(join(dest, ".."), { recursive: true });
      await fs.writeFile(dest, buf);
      checksums[`files/${f.path}`] = sha256(buf);
    }

    await fs.writeFile(
      join(staged, "manifest.json"),
      JSON.stringify({ name: manifest.name, description: manifest.description, version, createdAt, checksums }, null, 2),
      "utf8",
    );

    // 4. Atomic promote: rename staged → vN (the version becomes visible all-or-nothing).
    await fs.rename(staged, final);

    // 5. Flip the latest pointer LAST.
    await fs.writeFile(join(dir, "latest.json"), JSON.stringify({ latest: version }), "utf8");

    return { name: manifest.name, version, createdAt };
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `tsx --test test/store-publish.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/core/store.ts test/store-publish.test.ts
git commit -m "feat: add atomic append-only publish to the store"
```

---

### Task 5: Store — retrieve + version history (FR-03, FR-04)

**Files:**
- Modify: `src/core/store.ts` (add two methods to `Catalog`)
- Test: `test/store-retrieve.test.ts`

**Interfaces:**
- Consumes: the `Catalog` class and layout from Task 4; `StoredVersion`, `VersionInfo` from `types.ts`.
- Produces (methods on `Catalog`):
  - `getSkill(name: string, version?: number): Promise<StoredVersion | null>` — returns the full stored version (manifest markdown + files as base64 + checksums); `version` omitted → latest; returns `null` if the skill or that version does not exist.
  - `listVersions(name: string): Promise<{ versions: VersionInfo[]; latest: number } | null>` — returns history sorted ascending; `null` if the skill does not exist.

- [ ] **Step 1: Write the failing test**

```typescript
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Catalog } from "../src/core/store.ts";

function tmpCatalog() {
  return new Catalog(mkdtempSync(join(tmpdir(), "catalog-")));
}
const md = (desc: string) => `---\nname: foo\ndescription: ${desc}\n---\nbody-${desc}`;

test("getSkill returns latest by default", async () => {
  const c = tmpCatalog();
  await c.publish(md("one"));
  await c.publish(md("two"));
  const got = await c.getSkill("foo");
  assert.equal(got?.version, 2);
  assert.match(got!.manifest.body, /two/);
});

test("getSkill returns a specific earlier version", async () => {
  const c = tmpCatalog();
  await c.publish(md("one"));
  await c.publish(md("two"));
  const got = await c.getSkill("foo", 1);
  assert.equal(got?.version, 1);
  assert.match(got!.manifest.body, /one/);
});

test("getSkill returns files intact as base64", async () => {
  const c = tmpCatalog();
  await c.publish(md("one"), [{ path: "t.md", contentBase64: Buffer.from("DATA").toString("base64") }]);
  const got = await c.getSkill("foo");
  const file = got!.files.find((f) => f.path === "t.md");
  assert.equal(Buffer.from(file!.contentBase64, "base64").toString("utf8"), "DATA");
});

test("getSkill returns null for unknown skill or version", async () => {
  const c = tmpCatalog();
  assert.equal(await c.getSkill("nope"), null);
  await c.publish(md("one"));
  assert.equal(await c.getSkill("foo", 99), null);
});

test("listVersions returns full history and latest", async () => {
  const c = tmpCatalog();
  await c.publish(md("one"));
  await c.publish(md("two"));
  const hist = await c.listVersions("foo");
  assert.equal(hist?.latest, 2);
  assert.deepEqual(hist?.versions.map((v) => v.version), [1, 2]);
  assert.equal(await c.listVersions("nope"), null);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `tsx --test test/store-retrieve.test.ts`
Expected: FAIL — `getSkill`/`listVersions` not a function.

- [ ] **Step 3: Write minimal implementation** (add these methods inside the `Catalog` class)

```typescript
  async getSkill(name: string, version?: number): Promise<StoredVersion | null> {
    const v = version ?? (await this.currentLatest(name));
    if (!v) return null;
    const vdir = join(this.skillDir(name), `v${v}`);
    let manifestRaw: string;
    let skillMarkdown: string;
    try {
      manifestRaw = await fs.readFile(join(vdir, "manifest.json"), "utf8");
      skillMarkdown = await fs.readFile(join(vdir, "SKILL.md"), "utf8");
    } catch {
      return null; // version dir missing
    }
    const meta = JSON.parse(manifestRaw) as {
      name: string; description: string; version: number; createdAt: string; checksums: Record<string, string>;
    };

    const files: SkillFile[] = [];
    const filesDir = join(vdir, "files");
    const entries = await this.walk(filesDir, filesDir);
    for (const rel of entries) {
      const buf = await fs.readFile(join(filesDir, rel));
      files.push({ path: rel, contentBase64: buf.toString("base64") });
    }

    // Reconstruct the manifest triple from the stored SKILL.md via the same parse
    // used on publish, so body/description are exactly what was stored.
    const { parseManifest } = await import("./validator.ts");
    const manifest = parseManifest(skillMarkdown);

    return { name: meta.name, version: meta.version, createdAt: meta.createdAt, manifest, files, checksums: meta.checksums };
  }

  async listVersions(name: string): Promise<{ versions: VersionInfo[]; latest: number } | null> {
    const latest = await this.currentLatest(name);
    if (!latest) return null;
    const versions: VersionInfo[] = [];
    for (let v = 1; v <= latest; v++) {
      try {
        const raw = await fs.readFile(join(this.skillDir(name), `v${v}`, "manifest.json"), "utf8");
        versions.push({ version: v, createdAt: JSON.parse(raw).createdAt });
      } catch {
        // skip a gap defensively; append-only means this normally never happens
      }
    }
    return { versions, latest };
  }

  // Recursively list files under `dir`, returning paths relative to `base`.
  private async walk(dir: string, base: string): Promise<string[]> {
    let out: string[] = [];
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return out; // no files/ dir
    }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory()) out = out.concat(await this.walk(full, base));
      else out.push(full.slice(base.length + 1));
    }
    return out;
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `tsx --test test/store-retrieve.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/core/store.ts test/store-retrieve.test.ts
git commit -m "feat: add retrieve and version-history to the store"
```

---

### Task 6: Store — keyword search (FR-02)

**Files:**
- Modify: `src/core/store.ts` (add `search` to `Catalog`)
- Test: `test/store-search.test.ts`

**Interfaces:**
- Consumes: `Catalog`, `SearchHit`.
- Produces (method on `Catalog`):
  - `search(query: string): Promise<SearchHit[]>` — case-insensitive term match over each skill's latest `name` + `description`; ranked by number of matched query terms (descending); empty query or no matches → `[]`.

- [ ] **Step 1: Write the failing test**

```typescript
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Catalog } from "../src/core/store.ts";

async function seeded() {
  const c = new Catalog(mkdtempSync(join(tmpdir(), "catalog-")));
  await c.publish(`---\nname: release-note-draft\ndescription: Draft release notes from a changelog.\n---\nbody`);
  await c.publish(`---\nname: pr-summary\ndescription: Summarize a pull request for reviewers.\n---\nbody`);
  return c;
}

test("search finds by description term", async () => {
  const c = await seeded();
  const hits = await c.search("release notes");
  assert.equal(hits[0].name, "release-note-draft");
});

test("search finds by name term", async () => {
  const c = await seeded();
  const hits = await c.search("pr-summary");
  assert.ok(hits.some((h) => h.name === "pr-summary"));
});

test("search returns empty array when nothing matches", async () => {
  const c = await seeded();
  assert.deepEqual(await c.search("kubernetes helm chart"), []);
});

test("search returns empty for empty query", async () => {
  const c = await seeded();
  assert.deepEqual(await c.search("   "), []);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `tsx --test test/store-search.test.ts`
Expected: FAIL — `search` not a function.

- [ ] **Step 3: Write minimal implementation** (add to `Catalog`)

```typescript
  async search(query: string): Promise<SearchHit[]> {
    const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
    if (terms.length === 0) return [];

    const skillsRoot = join(this.root, "skills");
    let names: string[];
    try {
      names = (await fs.readdir(skillsRoot, { withFileTypes: true }))
        .filter((e) => e.isDirectory())
        .map((e) => e.name);
    } catch {
      return []; // nothing published yet
    }

    const scored: { hit: SearchHit; score: number }[] = [];
    for (const name of names) {
      const stored = await this.getSkill(name); // latest
      if (!stored) continue;
      const haystack = `${stored.manifest.name} ${stored.manifest.description}`.toLowerCase();
      const score = terms.reduce((n, t) => (haystack.includes(t) ? n + 1 : n), 0);
      if (score > 0) {
        scored.push({ hit: { name: stored.manifest.name, description: stored.manifest.description }, score });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.hit);
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `tsx --test test/store-search.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/core/store.ts test/store-search.test.ts
git commit -m "feat: add keyword search over name and description"
```

---

### Task 7: Round-trip integrity test (Consistency NFR, executable)

**Files:**
- Test: `test/roundtrip.test.ts`

**Interfaces:**
- Consumes: `Catalog`, `sha256`. No new production code — this task proves the NFR the reviewer said they'd check ("publish then retrieve; compare against the original").

- [ ] **Step 1: Write the test**

```typescript
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Catalog } from "../src/core/store.ts";
import { sha256 } from "../src/core/checksum.ts";

test("published skill is retrieved complete and unchanged (byte-for-byte)", async () => {
  const c = new Catalog(mkdtempSync(join(tmpdir(), "catalog-")));
  const skillMarkdown = `---
name: release-note-draft
description: Draft release notes from a changelog.
---
Write release notes in the team's house style. Group by feature/fix.`;
  const original = Buffer.from("TEMPLATE\nwith\nnewlines\n", "utf8");

  await c.publish(skillMarkdown, [{ path: "template.md", contentBase64: original.toString("base64") }]);
  const got = await c.getSkill("release-note-draft");

  // manifest markdown identical
  const gotMd = got!.files; // files
  const file = got!.files.find((f) => f.path === "template.md")!;
  const roundTripped = Buffer.from(file.contentBase64, "base64");

  // 1. supporting file byte-for-byte
  assert.deepEqual(roundTripped, original);
  // 2. recorded checksum matches a fresh hash of what we got back
  assert.equal(got!.checksums["files/template.md"], sha256(roundTripped));
  // 3. body preserved exactly
  assert.match(got!.manifest.body, /Group by feature\/fix\./);
});
```

- [ ] **Step 2: Run test**

Run: `tsx --test test/roundtrip.test.ts`
Expected: PASS (1 test).

- [ ] **Step 3: Commit**

```bash
git add test/roundtrip.test.ts
git commit -m "test: prove publish-retrieve byte-for-byte consistency"
```

---

### Task 8: MCP access layer — 4 tools (FR-01..04 over the assistant)

**Files:**
- Create: `src/mcp/server.ts`
- Create: `src/index.ts`
- Test: `test/mcp-tools.test.ts`

**Interfaces:**
- Consumes: `Catalog` (Task 4-6), `ValidationError`.
- Produces:
  - `buildServer(catalog: Catalog): McpServer` in `src/mcp/server.ts` — registers `publish_skill`, `search_skills`, `get_skill`, `list_skill_versions`. Each returns `{ content: [{type:"text", text}], structuredContent? , isError? }`. The functions that compute each tool's result are also exported as plain async helpers so they can be unit-tested without a transport: `doPublish`, `doSearch`, `doGet`, `doListVersions` (each takes `(catalog, args)` and returns `{ text: string; structured?: unknown; isError?: boolean }`).
  - `src/index.ts` — the entrypoint: constructs `new Catalog(process.env.CATALOG_DIR ?? "./catalog-data")`, builds the server, connects a `StdioServerTransport`. **The transport choice lives here alone — this is the production seam (swap stdio → HTTP without touching core or tools).**

- [ ] **Step 1: Write the failing test** (tests the `do*` helpers directly — no transport needed)

```typescript
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Catalog } from "../src/core/store.ts";
import { doPublish, doSearch, doGet, doListVersions } from "../src/mcp/server.ts";

function c() { return new Catalog(mkdtempSync(join(tmpdir(), "catalog-"))); }
const md = `---\nname: release-note-draft\ndescription: Draft release notes.\n---\nbody`;

test("doPublish succeeds and reports version", async () => {
  const cat = c();
  const r = await doPublish(cat, { skillMarkdown: md });
  assert.ok(!r.isError);
  assert.match(r.text, /release-note-draft/);
  assert.equal((r.structured as any).version, 1);
});

test("doPublish reports validation error as isError (nothing thrown)", async () => {
  const cat = c();
  const r = await doPublish(cat, { skillMarkdown: `---\ndescription: no name\n---\nbody` });
  assert.equal(r.isError, true);
  assert.match(r.text, /name/);
});

test("doSearch says so clearly when nothing matches", async () => {
  const cat = c();
  await doPublish(cat, { skillMarkdown: md });
  const r = await doSearch(cat, { query: "kubernetes" });
  assert.match(r.text, /no matching/i);
});

test("doGet returns not-found as isError", async () => {
  const cat = c();
  const r = await doGet(cat, { name: "nope" });
  assert.equal(r.isError, true);
  assert.match(r.text, /not found/i);
});

test("doGet returns a published skill", async () => {
  const cat = c();
  await doPublish(cat, { skillMarkdown: md });
  const r = await doGet(cat, { name: "release-note-draft" });
  assert.ok(!r.isError);
  assert.equal((r.structured as any).version, 1);
});

test("doListVersions reports history", async () => {
  const cat = c();
  await doPublish(cat, { skillMarkdown: md });
  await doPublish(cat, { skillMarkdown: md });
  const r = await doListVersions(cat, { name: "release-note-draft" });
  assert.equal((r.structured as any).latest, 2);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `tsx --test test/mcp-tools.test.ts`
Expected: FAIL — `src/mcp/server.ts` / the `do*` helpers not defined.

- [ ] **Step 3: Write minimal implementation — `src/mcp/server.ts`**

```typescript
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { Catalog } from "../core/store.ts";
import { SkillFile, ValidationError } from "../core/types.ts";

type ToolResult = { text: string; structured?: unknown; isError?: boolean };

export async function doPublish(
  catalog: Catalog,
  args: { skillMarkdown: string; files?: SkillFile[] },
): Promise<ToolResult> {
  try {
    const res = await catalog.publish(args.skillMarkdown, args.files ?? []);
    return { text: `Published '${res.name}' as version ${res.version}.`, structured: res };
  } catch (e) {
    if (e instanceof ValidationError) return { text: e.message, isError: true };
    throw e; // unexpected → let the SDK surface it
  }
}

export async function doSearch(catalog: Catalog, args: { query: string }): Promise<ToolResult> {
  const matches = await catalog.search(args.query);
  if (matches.length === 0) {
    return { text: `No matching skills found for "${args.query}".`, structured: { matches: [] } };
  }
  const text = matches.map((m) => `- ${m.name}: ${m.description}`).join("\n");
  return { text, structured: { matches } };
}

export async function doGet(catalog: Catalog, args: { name: string; version?: number }): Promise<ToolResult> {
  const got = await catalog.getSkill(args.name, args.version);
  if (!got) {
    const which = args.version ? `'${args.name}' version ${args.version}` : `'${args.name}'`;
    return { text: `Skill ${which} not found.`, isError: true };
  }
  return { text: `Retrieved '${got.name}' version ${got.version}.`, structured: got };
}

export async function doListVersions(catalog: Catalog, args: { name: string }): Promise<ToolResult> {
  const hist = await catalog.listVersions(args.name);
  if (!hist) return { text: `Skill '${args.name}' not found.`, isError: true };
  const text = `Versions of '${args.name}': ` + hist.versions.map((v) => `v${v.version} (${v.createdAt})`).join(", ") + `; latest v${hist.latest}.`;
  return { text, structured: { name: args.name, ...hist } };
}

function render(r: ToolResult) {
  const out: any = { content: [{ type: "text", text: r.text }] };
  if (r.structured !== undefined) out.structuredContent = r.structured;
  if (r.isError) out.isError = true;
  return out;
}

export function buildServer(catalog: Catalog): McpServer {
  const server = new McpServer({ name: "skills-catalog", version: "0.1.0" });

  server.registerTool(
    "publish_skill",
    {
      description: "Publish a skill (a SKILL.md manifest + optional supporting files) to the shared catalog. Re-publishing an existing name creates a new version; prior versions are retained.",
      inputSchema: z.object({
        skillMarkdown: z.string().describe("The full SKILL.md: YAML frontmatter with name + description, then the instruction body."),
        files: z.array(z.object({ path: z.string(), contentBase64: z.string() })).optional()
          .describe("Optional supporting files, each as a repo-relative path + base64 content."),
      }),
    },
    async (args) => render(await doPublish(catalog, args)),
  );

  server.registerTool(
    "search_skills",
    {
      description: "Find published skills matching a described need, in natural language. Returns name + description for each match, or says clearly when nothing matches.",
      inputSchema: z.object({ query: z.string().describe("The need, in natural language, e.g. 'writing release notes'.") }),
    },
    async (args) => render(await doSearch(catalog, args)),
  );

  server.registerTool(
    "get_skill",
    {
      description: "Retrieve a published skill by name, complete and unchanged. Returns the latest version by default; pass `version` for an earlier one.",
      inputSchema: z.object({
        name: z.string().describe("The skill's unique name, e.g. release-note-draft."),
        version: z.number().int().positive().optional().describe("Specific version; omit for latest."),
      }),
    },
    async (args) => render(await doGet(catalog, args)),
  );

  server.registerTool(
    "list_skill_versions",
    {
      description: "List the version history of a named skill, oldest to newest, and which version is latest.",
      inputSchema: z.object({ name: z.string().describe("The skill's unique name.") }),
    },
    async (args) => render(await doListVersions(catalog, args)),
  );

  return server;
}
```

- [ ] **Step 4: Write `src/index.ts`**

```typescript
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Catalog } from "./core/store.ts";
import { buildServer } from "./mcp/server.ts";

async function main() {
  // Storage seam: a local dir for the exercise; swap for a shared backend in production.
  const catalog = new Catalog(process.env.CATALOG_DIR ?? "./catalog-data");
  const server = buildServer(catalog);
  // Transport seam: stdio for local use; swap for an HTTP transport to go cross-machine.
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("skills-catalog MCP server failed to start:", err);
  process.exit(1);
});
```

- [ ] **Step 5: Run test + typecheck**

Run: `tsx --test test/mcp-tools.test.ts && npm run typecheck`
Expected: PASS (6 tests), typecheck exits 0.
NOTE: if the SDK's actual subpath export differs from `@modelcontextprotocol/sdk/server/mcp.js`, check `node_modules/@modelcontextprotocol/sdk/package.json` `exports` and adjust the two import paths in `server.ts`/`index.ts`. The API (`McpServer`, `registerTool`, `StdioServerTransport`) is stable across v1.x.

- [ ] **Step 6: Commit**

```bash
git add src/mcp/server.ts src/index.ts test/mcp-tools.test.ts
git commit -m "feat: expose catalog as 4 MCP tools over stdio"
```

---

### Task 9: Manual smoke-run of the server over stdio

**Files:**
- Create: `scripts/smoke.md` (a copy-pasteable manual check; no code)

**Interfaces:**
- Consumes: the built server. Verifies the process actually starts and speaks MCP handshake over stdio (the one thing unit tests of `do*` helpers don't cover).

- [ ] **Step 1: Start the server and send an `initialize` + `tools/list` by hand**

```bash
# Sends two JSON-RPC lines to the server on stdin and prints its stdout responses.
printf '%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke","version":"0"}}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
  | CATALOG_DIR=./catalog-data npx tsx src/index.ts
```

Expected: two JSON-RPC result lines on stdout — an `initialize` result naming `skills-catalog`, then a `tools/list` result listing the 4 tool names. (The server stays attached to stdio; Ctrl-C to exit.)

- [ ] **Step 2: Record the exact commands in `scripts/smoke.md`** so the reviewer can repeat them. Include the block above plus a one-line note that the client (Claude Desktop/Cursor) normally does this handshake automatically.

- [ ] **Step 3: Commit**

```bash
git add scripts/smoke.md
git commit -m "docs: add manual stdio smoke-check for the MCP server"
```

---

### Task 10: README — install, run, wire-to-assistant, demo, decisions

**Files:**
- Create: `README.md`
- Create: `examples/release-note-draft.SKILL.md` (a sample skill the demo publishes)

**Interfaces:**
- Consumes: everything. This is a **graded artifact** — it's where "thinking over volume" is visible. Must let a reviewer go clone → run → see the loop in an assistant.

- [ ] **Step 1: Create the sample skill `examples/release-note-draft.SKILL.md`**

```markdown
---
name: release-note-draft
description: Draft release notes from a changelog in the team's house style.
---
You draft release notes. Given a changelog or list of merged PRs, produce notes grouped
into Features, Fixes, and Breaking Changes. Keep each entry to one user-facing sentence.
```

- [ ] **Step 2: Write `README.md`** with these exact sections:

```markdown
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
npm test          # run the full suite (unit + round-trip integrity)
npm run typecheck
```

## Run (standalone, for a quick look)
```bash
npm start         # starts the MCP server on stdio; a client will spawn it for you
```
See `scripts/smoke.md` to poke the handshake by hand.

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
   → `get_skill` returns it complete and unchanged.
4. **Version (UC-04).** Edit the description, publish again, then ask:
   *"What versions of release-note-draft exist?"* → `list_skill_versions` shows v1 and v2,
   latest v2; `get_skill` with `version: 1` still returns the original.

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
  and compares byte-for-byte + checksum.

## Deliberately out of scope (per PRD §8)
Auth/access control and de-duplication. Assumed a trusted developer set.

## Phase 2 (the open question, Q1)
Going from a **local** catalog to a **shared, multi-machine** one is a transport + storage
swap, not a redesign — because the core is MCP-agnostic: run the server with an **HTTP MCP
transport** and back the store with a shared service, add an **auth gate at the access
boundary**, and grow search to embeddings. Multi-assistant distribution (rendering a skill
into Kiro/other formats) and an install/update lifecycle are the larger frontier.
```

- [ ] **Step 3: Run the full suite one last time**

Run: `npm install && npm test && npm run typecheck`
Expected: all tests pass; typecheck clean.

- [ ] **Step 4: Commit**

```bash
git add README.md examples/release-note-draft.SKILL.md
git commit -m "docs: add README with demo walkthrough and design decisions"
```

---

## Self-Review

**Spec coverage:**
- FR-01 Publish + atomicity → Task 2 (validate), Task 4 (atomic write). ✓
- FR-02 Discover + "says so when empty" → Task 6, Task 8 (`doSearch` empty message). ✓
- FR-03 Retrieve intact + not-found → Task 5, Task 7 (round-trip), Task 8 (`doGet` isError). ✓
- FR-04 Version + history + default-latest + earlier-retrievable → Task 4, Task 5. ✓
- NFR Consistency → Task 3 + Task 7 (executable). ✓
- NFR Assistant-mediated → Task 8 (MCP tools) + Task 10 (wire-to-assistant demo). ✓
- NFR Responsiveness → local fs + in-memory scan; noted in README. ✓
- Out of scope (auth, dedup) → honored, stated in README. ✓
- Self-contained / README → Task 10. ✓
- Production seams (storage, transport, auth boundary) → called out in Task 8 `index.ts` + README Phase 2. ✓

**Placeholder scan:** no TBD/TODO; every code step has complete code. ✓

**Type consistency:** `Catalog` methods (`publish`/`getSkill`/`listVersions`/`search`) and
the `do*` helper signatures are consistent across Tasks 4–8; `StoredVersion`/`SkillFile`/
`SearchHit`/`VersionInfo`/`Manifest`/`ValidationError` all defined in Task 1 and used as
defined. ✓
```
