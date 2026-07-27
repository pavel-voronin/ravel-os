import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { m1PortableProjection } from "../fixtures/m1-portable.ts";

test("M1 portable fixture is the current TypeScript projection", async () => {
  const fixture = JSON.parse(
    await readFile("conformance/m1-portable.json", "utf8"),
  ) as unknown;

  assert.deepEqual(fixture, m1PortableProjection());
});
