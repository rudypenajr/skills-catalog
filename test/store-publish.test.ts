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

test("publish rejects a path-traversal file path and writes nothing", async () => {
  const c = tmpCatalog();
  await assert.rejects(
    () => c.publish(md(), [{ path: "../escape.txt", contentBase64: Buffer.from("X").toString("base64") }]),
    ValidationError,
  );
  // nothing created for this skill
  assert.ok(!existsSync(join((c as any).root, "skills/release-note-draft")));
});
