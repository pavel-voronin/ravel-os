import assert from "node:assert/strict";
import test from "node:test";
import { apply } from "../model/apply.ts";
import {
  executionStateHash,
  historyHash,
  worldHeadHash,
} from "../model/canonical-hash.ts";
import { assertSystemInvariants } from "../model/invariants.ts";
import { applied, basicWorld, forkedWorldsWithPendingIntent } from "./helpers.ts";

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
    fuel: 10,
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
