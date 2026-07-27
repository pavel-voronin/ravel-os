import assert from "node:assert/strict";
import test from "node:test";
import { applied, forkedWorldsWithPendingIntent } from "./helpers.ts";
import {
  constructNaiveSplitClaimState,
  exploreTransitionCrashes,
} from "../durability/refinement.ts";
import { canonicalize } from "../model/canonical-hash.ts";
import { assertSystemInvariants, InvariantViolation } from "../model/invariants.ts";
import { initializeStorage } from "../durability/transition-plan.ts";
import { recover } from "../durability/recovery.ts";
import { headChecksum } from "../durability/records.ts";

test("unified SystemHead publication refines claim_effect at every crash point", () => {
  const before = forkedWorldsWithPendingIntent();
  const intentId = Object.keys(before.worlds.A?.intents ?? {})[0];
  assert.ok(intentId);
  const after = applied(before, {
    kind: "claim_effect",
    worldId: "A",
    intentId,
    expectedFrontier: 0,
  }).state;

  const cases = exploreTransitionCrashes(before, after);
  assert.equal(cases.length, 5);
  assert.deepEqual(
    cases.map((entry) => entry.outcome),
    ["Before", "Before", "Before", "Before", "After"],
  );
});

test("split publication creates the forbidden third state", () => {
  const before = forkedWorldsWithPendingIntent();
  const intentId = Object.keys(before.worlds.A?.intents ?? {})[0];
  assert.ok(intentId);
  const after = applied(before, {
    kind: "claim_effect",
    worldId: "A",
    intentId,
    expectedFrontier: 0,
  }).state;
  const hybrid = constructNaiveSplitClaimState(before, after, "A", "D");

  assert.notEqual(canonicalize(hybrid), canonicalize(before));
  assert.notEqual(canonicalize(hybrid), canonicalize(after));
  assert.throws(() => assertSystemInvariants(hybrid), InvariantViolation);
});

test("recovery ignores a higher-generation torn head", () => {
  const state = forkedWorldsWithPendingIntent();
  const storage = initializeStorage(state);
  const rootHash = Object.keys(storage.durableRecords)[0];
  assert.ok(rootHash);
  storage.durableHeads.B = {
    slot: "B",
    generation: 99,
    rootHash,
    checksum: `${headChecksum("B", 99, rootHash)}-torn`,
  };

  assert.deepEqual(recover(storage), state);
});

test("recovery ignores a valid-looking head whose root content is corrupt", () => {
  const state = forkedWorldsWithPendingIntent();
  const storage = initializeStorage(state);
  const rootHash = Object.keys(storage.durableRecords)[0];
  assert.ok(rootHash);
  const corruptState = structuredClone(state);
  const world = corruptState.worlds.W;
  assert.ok(world);
  world.logicalTime += 999;
  storage.durableRecords.corrupt = {
    hash: "corrupt",
    state: corruptState,
  };
  storage.durableHeads.B = {
    slot: "B",
    generation: 99,
    rootHash: "corrupt",
    checksum: headChecksum("B", 99, "corrupt"),
  };

  assert.deepEqual(recover(storage), state);
});

test("DispatchStarted publication also refines at every crash point", () => {
  let before = forkedWorldsWithPendingIntent();
  const intentId = Object.keys(before.worlds.A?.intents ?? {})[0];
  assert.ok(intentId);
  before = applied(before, {
    kind: "claim_effect",
    worldId: "A",
    intentId,
    expectedFrontier: 0,
  }).state;
  const after = applied(before, {
    kind: "mark_dispatch_started",
    worldId: "A",
    intentId,
  }).state;

  const cases = exploreTransitionCrashes(before, after);
  assert.equal(cases.at(-1)?.outcome, "After");
  assert.ok(cases.slice(0, -1).every((entry) => entry.outcome === "Before"));
});
