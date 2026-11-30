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
