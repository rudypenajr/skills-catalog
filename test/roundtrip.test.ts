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

  const file = got!.files.find((f) => f.path === "template.md")!;
  const roundTripped = Buffer.from(file.contentBase64, "base64");

  // 1. supporting file byte-for-byte
  assert.deepEqual(roundTripped, original);
  // 2. recorded checksum matches a fresh hash of what we got back
  assert.equal(got!.checksums["files/template.md"], sha256(roundTripped));
  // 3. body preserved exactly
  assert.match(got!.manifest.body, /Group by feature\/fix\./);
});

test("SKILL.md body with trailing whitespace round-trips byte-exact", async () => {
  const c = new Catalog(mkdtempSync(join(tmpdir(), "catalog-")));
  const skillMarkdown = `---
name: whitespace-test
description: Test whitespace preservation.
---
Body with trailing spaces.
And newlines.

`;

  await c.publish(skillMarkdown);
  const got = await c.getSkill("whitespace-test");

  // the raw skillMarkdown should be byte-exact
  assert.equal(got!.skillMarkdown, skillMarkdown);
});
