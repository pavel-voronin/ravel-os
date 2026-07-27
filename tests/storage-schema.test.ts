import assert from "node:assert/strict";
import test from "node:test";
import {
  headChecksum,
  isValidHead,
  type HeadSlot,
} from "../durability/records.ts";
import { recover } from "../durability/recovery.ts";
import { executeStorageStep } from "../durability/storage-machine.ts";
import {
  buildTransitionPlan,
  initializeStorage,
} from "../durability/transition-plan.ts";
import { canonicalize, hashValue } from "../model/canonical-hash.ts";
import {
  assertSystemInvariants,
  InvariantViolation,
} from "../model/invariants.ts";
import type { SystemState } from "../model/state.ts";
import { applied, basicWorld } from "./helpers.ts";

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

test("publication rejects generation exhaustion before creating storage steps", () => {
  const before = basicWorld();
  const after = applied(before, {
    kind: "fork_world",
    sourceWorldId: "W",
    childWorldId: "generation-after",
  }).state;
  const storage = initializeStorage(before);
  const current = storage.durableHeads.A;
  assert.ok(current);
  storage.durableHeads.A = {
    ...current,
    generation: Number.MAX_SAFE_INTEGER,
    checksum: headChecksum(
      "A",
      Number.MAX_SAFE_INTEGER,
      current.rootHash,
    ),
  };
  assert.equal(isValidHead(storage.durableHeads.A), true);
  const storageBytes = canonicalize(storage);

  assert.throws(
    () => buildTransitionPlan(storage, before, after),
    /SystemHead generation exhausted/,
  );
  assert.equal(canonicalize(storage), storageBytes);

  const invalidNextHead: HeadSlot = {
    slot: "B",
    generation: Number.MAX_SAFE_INTEGER + 1,
    rootHash: current.rootHash,
    checksum: headChecksum(
      "B",
      Number.MAX_SAFE_INTEGER + 1,
      current.rootHash,
    ),
  };
  assert.equal(isValidHead(invalidNextHead), false);
  assert.throws(
    () =>
      executeStorageStep(storage, {
        kind: "BufferHead",
        head: invalidNextHead,
      }),
    /Cannot buffer invalid SystemHead/,
  );
});
