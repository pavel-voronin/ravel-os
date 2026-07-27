import assert from "node:assert/strict";
import { canonicalize } from "../model/canonical-hash.ts";
import {
  basicWorld,
  dispatchStartedBranchA,
  forkedWorldsWithPendingIntent,
  intentIdIn,
  mustApply,
  worldWithDeliveredMessage,
} from "../fixtures/v0a.ts";
import {
  exploreTransitionCrashes,
  type CrashCase,
} from "../durability/refinement.ts";
import { headChecksum } from "../durability/records.ts";
import { recover } from "../durability/recovery.ts";
import { initializeStorage } from "../durability/transition-plan.ts";
import type { SystemState } from "../model/state.ts";

interface RefinementCase {
  readonly transition: string;
  readonly cases: readonly CrashCase[];
}

function refine(
  transition: string,
  before: SystemState,
  after: SystemState,
): RefinementCase {
  return {
    transition,
    cases: exploreTransitionCrashes(before, after),
  };
}

const stepBefore = worldWithDeliveredMessage("increment-refinement", {
  kind: "increment",
  amount: 1,
});
const stepAfter = mustApply(stepBefore, {
  kind: "step_actor",
  worldId: "W",
  actorId: "counter",
}).state;

const forkBefore = basicWorld();
const forkAfter = mustApply(forkBefore, {
  kind: "fork_world",
  sourceWorldId: "W",
  childWorldId: "forked",
}).state;

const claimBefore = forkedWorldsWithPendingIntent();
const claimIntentId = intentIdIn(claimBefore, "A");
const claimAfter = mustApply(claimBefore, {
  kind: "claim_effect",
  worldId: "A",
  intentId: claimIntentId,
  expectedFrontier: 0,
}).state;

const outcomeBefore = dispatchStartedBranchA();
const outcomeIntentId = intentIdIn(outcomeBefore, "A");
const outcomeAfter = mustApply(outcomeBefore, {
  kind: "record_effect_outcome",
  worldId: "A",
  intentId: outcomeIntentId,
  outcome: "Succeeded",
  detail: { receipt: "refinement-receipt" },
}).state;

const results = [
  refine("step_actor", stepBefore, stepAfter),
  refine("fork_world", forkBefore, forkAfter),
  refine("claim_effect", claimBefore, claimAfter),
  refine("record_effect_outcome", outcomeBefore, outcomeAfter),
];

for (const result of results) {
  assert.ok(result.cases.length > 0);
  assert.ok(
    result.cases.every(
      (crashCase) =>
        crashCase.outcome === "Before" || crashCase.outcome === "After",
    ),
  );
}

const storage = initializeStorage(claimBefore);
const originalRoot = Object.keys(storage.durableRecords)[0];
assert.ok(originalRoot);
storage.durableHeads.B = {
  slot: "B",
  generation: 99,
  rootHash: originalRoot,
  checksum: `${headChecksum("B", 99, originalRoot)}-torn`,
};
assert.equal(canonicalize(recover(storage)), canonicalize(claimBefore));

const corruptStorage = initializeStorage(claimBefore);
const corruptState = structuredClone(claimBefore);
const corruptWorld = corruptState.worlds.A;
assert.ok(corruptWorld);
corruptWorld.logicalTime += 99;
corruptStorage.durableRecords.corrupt = {
  hash: "corrupt",
  state: corruptState,
};
corruptStorage.durableHeads.B = {
  slot: "B",
  generation: 99,
  rootHash: "corrupt",
  checksum: headChecksum("B", 99, "corrupt"),
};
assert.equal(canonicalize(recover(corruptStorage)), canonicalize(claimBefore));

console.log("V0A durability refinement");
console.log("--------------------------");
for (const result of results) {
  console.log(
    `${result.transition}: ${result.cases.length} crash prefixes, exact before/after only`,
  );
}
console.log("Torn head: rejected");
console.log("Corrupt root: rejected");
console.log("Result: PASS");
