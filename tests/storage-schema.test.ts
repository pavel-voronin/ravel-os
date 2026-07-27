import assert from "node:assert/strict";
import test from "node:test";
import { headChecksum, type HeadSlot } from "../durability/records.ts";
import { recover } from "../durability/recovery.ts";
import {
  buildTransitionPlan,
  initializeStorage,
} from "../durability/transition-plan.ts";
import { hashValue } from "../model/canonical-hash.ts";
import {
  assertSystemInvariants,
  InvariantViolation,
} from "../model/invariants.ts";
import type { SystemState } from "../model/state.ts";
import { basicWorld } from "./helpers.ts";

function installCandidate(
  storage: ReturnType<typeof initializeStorage>,
  state: unknown,
  generation = 99,
): void {
  const rootHash = hashValue(state);
  storage.durableRecords[rootHash] = {
    hash: rootHash,
    state: state as SystemState,
  };
  storage.durableHeads.B = {
    slot: "B",
    generation,
    rootHash,
    checksum: headChecksum("B", generation, rootHash),
  };
}

test("recovery ignores a content-hash-correct root with no SystemState schema", () => {
  const before = basicWorld();
  const storage = initializeStorage(before);
  installCandidate(storage, {});

  assert.deepEqual(recover(storage), before);
});

test("array-backed map fields fail invariants and cannot win recovery", () => {
  const before = basicWorld();
  const invalidStates: SystemState[] = [];

  for (const field of [
    "worlds",
    "externalDomains",
    "observations",
    "claims",
    "historyRecords",
  ] as const) {
    const candidate = structuredClone(before);
    (candidate as unknown as Record<string, unknown>)[field] = [];
    invalidStates.push(candidate);
  }
  const nestedCandidate = structuredClone(before);
  (nestedCandidate.worlds.W as unknown as Record<string, unknown>).actors = [];
  invalidStates.push(nestedCandidate);

  for (const candidate of invalidStates) {
    assert.throws(
      () => assertSystemInvariants(candidate),
      InvariantViolation,
    );
    const storage = initializeStorage(before);
    installCandidate(storage, candidate);
    assert.deepEqual(recover(storage), before);
  }
});

test("publication rejects logical states whose shape is valid but invariants fail", () => {
  const before = basicWorld();
  const invalid = structuredClone(before);
  invalid.externalDomains.D!.currentFrontier = 99;
  invalid.worlds.W!.externalCursor = 99;

  assert.throws(() => assertSystemInvariants(invalid), InvariantViolation);
  assert.throws(() => initializeStorage(invalid), InvariantViolation);
  assert.throws(
    () => buildTransitionPlan(initializeStorage(before), before, invalid),
    InvariantViolation,
  );

  const storage = initializeStorage(before);
  installCandidate(storage, invalid);
  assert.deepEqual(recover(storage), before);
});

test("recovery ignores malformed and non-finite heads without throwing", () => {
  const before = basicWorld();
  const malformedHeads: unknown[] = [
    {},
    {
      slot: "B",
      generation: Number.NaN,
      rootHash: "0".repeat(64),
      checksum: "0".repeat(32),
    },
    {
      slot: "B",
      generation: 1,
      rootHash: "0".repeat(64),
    },
  ];
  const accessorHead = {
    slot: "B",
    generation: 1,
    rootHash: "0".repeat(64),
  };
  Object.defineProperty(accessorHead, "checksum", {
    get: () => "0".repeat(32),
    enumerable: true,
  });
  malformedHeads.push(accessorHead);

  for (const malformed of malformedHeads) {
    const storage = initializeStorage(before);
    storage.durableHeads.B = malformed as HeadSlot;
    assert.doesNotThrow(() => recover(storage));
    assert.deepEqual(recover(storage), before);
  }
});
