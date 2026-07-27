import assert from "node:assert/strict";
import test from "node:test";
import { apply } from "../model/apply.ts";
import {
  canonicalize,
  hashValue,
  InvalidJsonValue,
} from "../model/canonical-hash.ts";
import { headChecksum } from "../durability/records.ts";
import { recover } from "../durability/recovery.ts";
import { initializeStorage } from "../durability/transition-plan.ts";
import { basicWorld } from "./helpers.ts";

function sparseArray(): unknown[] {
  return new Array(1);
}

test("canonical hashing rejects values outside the complete JSON domain", () => {
  const cyclic: { self?: unknown } = {};
  cyclic.self = cyclic;
  const hidden = {};
  Object.defineProperty(hidden, "value", {
    value: 1,
    enumerable: false,
  });

  const invalid: readonly unknown[] = [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    undefined,
    1n,
    Symbol("not-json"),
    () => "not-json",
    new Date(0),
    sparseArray(),
    [undefined],
    { value: undefined },
    cyclic,
    hidden,
  ];

  for (const value of invalid) {
    assert.throws(() => canonicalize(value), InvalidJsonValue);
    assert.throws(() => hashValue(value), InvalidJsonValue);
  }
  assert.equal(canonicalize({ value: null }), '{"value":null}');
});

test("public commands reject non-JSON payloads without changing state", () => {
  const state = basicWorld();
  const before = canonicalize(state);
  const invalidPayloads: readonly unknown[] = [
    { value: Number.NaN },
    { value: Number.POSITIVE_INFINITY },
    { value: undefined },
    sparseArray(),
  ];

  for (const [index, payload] of invalidPayloads.entries()) {
    const result = apply(
      state,
      {
        kind: "append_observation",
        observationId: `invalid-${index}`,
        source: "adversarial",
        payload,
      } as never,
    );
    assert.deepEqual(result, {
      kind: "Rejected",
      reason: "InvalidJsonValue",
    });
    assert.equal(canonicalize(state), before);
  }
});

test("recovery ignores a higher valid-looking head with a non-JSON root", () => {
  const state = basicWorld();
  const storage = initializeStorage(state);
  const corrupt = structuredClone(state);
  const actor = corrupt.worlds.W?.actors.counter;
  assert.ok(actor);
  actor.state = {
    ...actor.state,
    content: { value: Number.NaN } as never,
  };
  storage.durableRecords["non-json-root"] = {
    hash: "non-json-root",
    state: corrupt,
  };
  storage.durableHeads.B = {
    slot: "B",
    generation: 99,
    rootHash: "non-json-root",
    checksum: headChecksum("B", 99, "non-json-root"),
  };

  assert.deepEqual(recover(storage), state);
});
