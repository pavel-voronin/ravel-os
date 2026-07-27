import assert from "node:assert/strict";
import test from "node:test";
import { runCuratedMutations } from "../mutations/v0a.ts";

test("every curated V0A architecture mutant is killed", () => {
  const results = runCuratedMutations();
  assert.equal(results.length, 15);
  assert.deepEqual(
    results.filter((result) => !result.killed),
    [],
  );
});
