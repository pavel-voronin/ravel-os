import assert from "node:assert/strict";
import { canonicalize, hashValue } from "../model/canonical-hash.ts";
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
const corruptHash = hashValue({ declared: "corrupt-root" });
corruptStorage.durableRecords[corruptHash] = {
  hash: corruptHash,
  state: corruptState,
};
corruptStorage.durableHeads.B = {
  slot: "B",
  generation: 99,
  rootHash: corruptHash,
  checksum: headChecksum("B", 99, corruptHash),
};
assert.equal(canonicalize(recover(corruptStorage)), canonicalize(claimBefore));

const malformedHeadStorage = initializeStorage(claimBefore);
malformedHeadStorage.durableHeads.B = {
  slot: "B",
  generation: Number.NaN,
  rootHash: "0".repeat(64),
  checksum: "0".repeat(32),
};
assert.equal(
  canonicalize(recover(malformedHeadStorage)),
  canonicalize(claimBefore),
);

const schemaInvalidStorage = initializeStorage(claimBefore);
const schemaInvalidState = {};
const schemaInvalidHash = hashValue(schemaInvalidState);
schemaInvalidStorage.durableRecords[schemaInvalidHash] = {
  hash: schemaInvalidHash,
  state: schemaInvalidState as never,
};
schemaInvalidStorage.durableHeads.B = {
  slot: "B",
  generation: 99,
  rootHash: schemaInvalidHash,
  checksum: headChecksum("B", 99, schemaInvalidHash),
};
assert.equal(
  canonicalize(recover(schemaInvalidStorage)),
  canonicalize(claimBefore),
);

const invariantInvalidState = structuredClone(claimBefore);
invariantInvalidState.externalDomains.D!.currentFrontier = 99;
const invariantInvalidHash = hashValue(invariantInvalidState);
const invariantInvalidStorage = initializeStorage(claimBefore);
invariantInvalidStorage.durableRecords[invariantInvalidHash] = {
  hash: invariantInvalidHash,
  state: invariantInvalidState,
};
invariantInvalidStorage.durableHeads.B = {
  slot: "B",
  generation: 99,
  rootHash: invariantInvalidHash,
  checksum: headChecksum("B", 99, invariantInvalidHash),
};
assert.equal(
  canonicalize(recover(invariantInvalidStorage)),
  canonicalize(claimBefore),
);
assert.throws(() =>
  buildTransitionPlan(
    initializeStorage(claimBefore),
    claimBefore,
    invariantInvalidState,
  ),
);

const exhaustedGenerationStorage = initializeStorage(claimBefore);
const exhaustedGenerationHead = exhaustedGenerationStorage.durableHeads.A;
assert.ok(exhaustedGenerationHead);
exhaustedGenerationStorage.durableHeads.A = {
  ...exhaustedGenerationHead,
  generation: Number.MAX_SAFE_INTEGER,
  checksum: headChecksum(
    "A",
    Number.MAX_SAFE_INTEGER,
    exhaustedGenerationHead.rootHash,
  ),
};
assert.equal(
  isValidHead(exhaustedGenerationStorage.durableHeads.A),
  true,
);
const exhaustedGenerationStorageBytes = canonicalize(
  exhaustedGenerationStorage,
);
assert.throws(
  () =>
    buildTransitionPlan(
      exhaustedGenerationStorage,
      claimBefore,
      claimAfter,
    ),
  /SystemHead generation exhausted/,
);
assert.equal(
  canonicalize(exhaustedGenerationStorage),
  exhaustedGenerationStorageBytes,
);
const overflowHead: HeadSlot = {
  slot: "B",
  generation: Number.MAX_SAFE_INTEGER + 1,
  rootHash: exhaustedGenerationHead.rootHash,
  checksum: headChecksum(
    "B",
    Number.MAX_SAFE_INTEGER + 1,
    exhaustedGenerationHead.rootHash,
  ),
};
assert.equal(isValidHead(overflowHead), false);
assert.throws(
  () =>
    executeStorageStep(exhaustedGenerationStorage, {
      kind: "BufferHead",
      head: overflowHead,
    }),
  /Cannot buffer invalid SystemHead/,
);

console.log("V0A durability refinement");
console.log("--------------------------");
for (const result of results) {
  console.log(
    `${result.transition}: ${result.cases.length} crash prefixes, exact before/after only`,
  );
}
console.log("Torn head: rejected");
console.log("Corrupt root: rejected");
console.log("Malformed head: ignored");
console.log("Schema-invalid root: ignored");
console.log("Invariant-invalid root: ignored");
console.log("Invariant-invalid publication: rejected");
console.log("Generation exhaustion: rejected before plan");
console.log("Result: PASS");
