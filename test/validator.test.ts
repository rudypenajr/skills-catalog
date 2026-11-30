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
