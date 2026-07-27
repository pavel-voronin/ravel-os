import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { semanticId } from "../model/canonical-hash.ts";
import type { JsonValue } from "../model/state.ts";

interface IdentifierFixture {
  readonly name: string;
  readonly parts: JsonValue[];
  readonly expected: string;
}

interface ConformanceFixture {
  readonly schemaVersion: number;
  readonly identifiers: IdentifierFixture[];
}

test("reference semantic IDs match the shared Rust conformance fixture", () => {
  const fixture = JSON.parse(
    readFileSync(
      new URL("../conformance/m0-identifiers.json", import.meta.url),
      "utf8",
    ),
  ) as ConformanceFixture;

  assert.equal(fixture.schemaVersion, 1);
  for (const identifier of fixture.identifiers) {
    assert.equal(
      semanticId(...identifier.parts),
      identifier.expected,
      identifier.name,
    );
  }
});
