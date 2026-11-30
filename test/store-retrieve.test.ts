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
