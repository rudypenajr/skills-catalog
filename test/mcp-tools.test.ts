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
