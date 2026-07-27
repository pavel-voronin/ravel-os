import assert from "node:assert/strict";
import test from "node:test";
import { apply } from "../model/apply.ts";
import {
  canonicalize,
  executionStateHash,
  historyHash,
  worldHeadHash,
} from "../model/canonical-hash.ts";
import { assertSystemInvariants } from "../model/invariants.ts";
import {
  applied,
  basicWorld,
  claimedBranchA,
  counterDefinition,
  dispatchStartedBranchA,
  forkedWorldsWithPendingIntent,
  intentIdIn,
} from "./helpers.ts";

test("an observation can be delivered without advancing the external frontier", () => {
  let state = basicWorld();
  state = applied(state, {
    kind: "append_observation",
    observationId: "increment-1",
    source: "keyboard",
    payload: { kind: "increment", amount: 1 },
  }).state;
  state = applied(state, {
    kind: "deliver_observation",
    worldId: "W",
    observationId: "increment-1",
    actorId: "counter",
  }).state;

  assert.equal(state.externalDomains.D?.currentFrontier, 0);
  assert.equal(state.worlds.W?.externalCursor, 0);
  assertSystemInvariants(state);
});

test("equivalent forks have equal execution hashes and distinct histories", () => {
  const state = forkedWorldsWithPendingIntent();
  const worldA = state.worlds.A;
  const worldB = state.worlds.B;
  assert.ok(worldA);
  assert.ok(worldB);

  assert.equal(executionStateHash(worldA), executionStateHash(worldB));
  assert.notEqual(historyHash(state, "A"), historyHash(state, "B"));
  assert.notEqual(worldHeadHash(state, "A"), worldHeadHash(state, "B"));
  assert.deepEqual(Object.keys(worldA.intents), Object.keys(worldB.intents));
});

test("only one compatible branch claims the next frontier position", () => {
  let state = forkedWorldsWithPendingIntent();
  const intentId = Object.keys(state.worlds.A?.intents ?? {})[0];
  assert.ok(intentId);

  state = applied(state, {
    kind: "claim_effect",
    worldId: "A",
    intentId,
    expectedFrontier: 0,
  }).state;

  const losingClaim = apply(state, {
    kind: "claim_effect",
    worldId: "B",
    intentId,
    expectedFrontier: 0,
  });
  assert.deepEqual(losingClaim, {
    kind: "Rejected",
    reason: "FrontierConflict",
  });
  assert.equal(state.externalDomains.D?.currentFrontier, 1);
  assert.equal(state.worlds.A?.externalCursor, 1);
  assert.equal(state.worlds.B?.externalCursor, 0);
  assert.equal(Object.keys(state.claims).length, 1);
});

test("a deterministic actor fault consumes the message without partial state", () => {
  let state = basicWorld();
  state = applied(state, {
    kind: "append_observation",
    observationId: "burn-1",
    source: "test",
    payload: { kind: "burn", cost: 100 },
  }).state;
  state = applied(state, {
    kind: "deliver_observation",
    worldId: "W",
    observationId: "burn-1",
    actorId: "counter",
  }).state;
  const beforeState = state.worlds.W?.actors.counter?.state;

  state = applied(state, {
    kind: "step_actor",
    worldId: "W",
    actorId: "counter",
  }).state;

  const actor = state.worlds.W?.actors.counter;
  assert.ok(actor);
  assert.equal(actor.status, "Faulted");
  assert.deepEqual(actor.state, beforeState);
  assert.equal(actor.inbox.length, 0);
  assert.equal(actor.deadLetters.length, 1);
  assert.equal(actor.deadLetters[0]?.fault.kind, "OutOfFuel");
});

test("effect outcome cannot be recorded before durable dispatch semantics begin", () => {
  let state = forkedWorldsWithPendingIntent();
  const intentId = Object.keys(state.worlds.A?.intents ?? {})[0];
  assert.ok(intentId);
  state = applied(state, {
    kind: "claim_effect",
    worldId: "A",
    intentId,
    expectedFrontier: 0,
  }).state;

  const result = apply(state, {
    kind: "record_effect_outcome",
    worldId: "A",
    intentId,
    outcome: "Succeeded",
    detail: { receipt: "impossible" },
  });
  assert.deepEqual(result, {
    kind: "Rejected",
    reason: "DispatchNotStarted",
  });
});

test("unknown commands cannot inject a caller-selected actor fault", () => {
  const state = basicWorld();
  const result = apply(
    state,
    {
      kind: "commit_actor_fault",
      worldId: "W",
      actorId: "counter",
      reason: "caller-selected",
    } as never,
  );
  assert.deepEqual(result, {
    kind: "Rejected",
    reason: "UnknownCommand:commit_actor_fault",
  });
});

test("a caller cannot override the durable actor fuel policy", () => {
  const state = applied(
    applied(basicWorld(), {
      kind: "append_observation",
      observationId: "fuel-policy",
      source: "test",
      payload: { kind: "increment", amount: 1 },
    }).state,
    {
      kind: "deliver_observation",
      worldId: "W",
      observationId: "fuel-policy",
      actorId: "counter",
    },
  ).state;
  const before = executionStateHash(state.worlds.W!);

  const injected = apply(
    state,
    {
      kind: "step_actor",
      worldId: "W",
      actorId: "counter",
      fuel: 0,
    } as never,
  );
  assert.deepEqual(injected, {
    kind: "Rejected",
    reason: "CallerControlledFuel",
  });
  assert.equal(executionStateHash(state.worlds.W!), before);

  const trusted = applied(state, {
    kind: "step_actor",
    worldId: "W",
    actorId: "counter",
  });
  assert.equal(
    trusted.state.worlds.W?.actors.counter?.state.content &&
      (
        trusted.state.worlds.W.actors.counter.state.content as {
          counter?: number;
        }
      ).counter,
    1,
  );
});

test("forked worlds do not share mutable actor containers", () => {
  const state = forkedWorldsWithPendingIntent();
  const branchA = state.worlds.A;
  const branchB = state.worlds.B;
  assert.ok(branchA);
  assert.ok(branchB);
  assert.notStrictEqual(branchA.actors, branchB.actors);
  const beforeB = structuredClone(branchB.actors.counter?.state.content);
  const actorA = branchA.actors.counter;
  assert.ok(actorA);
  actorA.state = {
    ...actorA.state,
    content: { counter: 999 },
  };
  assert.deepEqual(branchB.actors.counter?.state.content, beforeB);
});

test("a fork cannot dispatch or resolve another world's reserved claim", () => {
  let reserved = claimedBranchA();
  const intentId = intentIdIn(reserved, "A");
  reserved = applied(reserved, {
    kind: "fork_world",
    sourceWorldId: "A",
    childWorldId: "C",
  }).state;

  const childDispatch = apply(reserved, {
    kind: "mark_dispatch_started",
    worldId: "C",
    intentId,
  });
  assert.deepEqual(childDispatch, {
    kind: "Rejected",
    reason: "ClaimOwnershipMismatch",
  });

  let dispatched = dispatchStartedBranchA();
  dispatched = applied(dispatched, {
    kind: "fork_world",
    sourceWorldId: "A",
    childWorldId: "C",
  }).state;
  const childOutcome = apply(dispatched, {
    kind: "record_effect_outcome",
    worldId: "C",
    intentId,
    outcome: "KnownFailure",
    detail: { adversarial: true },
  });
  assert.deepEqual(childOutcome, {
    kind: "Rejected",
    reason: "ClaimOwnershipMismatch",
  });
  assert.equal(Object.keys(dispatched.claims).length, 1);
});

test("one claim cannot have contradictory terminal outcomes", () => {
  let state = dispatchStartedBranchA();
  const intentId = intentIdIn(state, "A");
  state = applied(state, {
    kind: "record_effect_outcome",
    worldId: "A",
    intentId,
    outcome: "Succeeded",
    detail: { receipt: "one" },
  }).state;

  const claimId = Object.keys(state.claims)[0];
  assert.ok(claimId);
  state.evidence.push({
    id: "contradictory-outcome",
    kind: "EffectOutcome",
    claimId,
    outcome: "KnownFailure",
    detail: { receipt: "two" },
  });
  assert.throws(
    () => assertSystemInvariants(state),
    /multiple outcome evidence records/,
  );
});

test("create_actor rejects duplicate send-target identifiers", () => {
  const state = basicWorld();
  const stateHash = canonicalize(state);
  assert.deepEqual(
    apply(state, {
      kind: "create_actor",
      worldId: "W",
      actorId: "duplicate-targets",
      definition: counterDefinition,
      initialState: { counter: 0 },
      effectDomainId: null,
      sendTargets: ["counter", "counter"],
    }),
    {
      kind: "Rejected",
      reason: "InvalidCommand",
    },
  );
  assert.equal(canonicalize(state), stateHash);
});
