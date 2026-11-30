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
