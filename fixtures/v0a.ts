import { apply, type Applied } from "../model/apply.ts";
import type { Command } from "../model/commands.ts";
import {
  emptySystemState,
  type ActorDefinition,
  type SystemState,
} from "../model/state.ts";

export const v0aActorDefinition: ActorDefinition = {
  kind: "counter-v1",
  codeHash: "counter-v1-code",
  runtimeAbiVersion: "world-abi-v0",
  defaultFuel: 10,
  supervisorId: null,
};

export function mustApply(state: SystemState, command: Command): Applied {
  const result = apply(state, command);
  if (result.kind === "Rejected") {
    throw new Error(`${command.kind} rejected: ${result.reason}`);
  }
  return result;
}

export function basicWorld(): SystemState {
  let state = emptySystemState();
  state = mustApply(state, {
    kind: "create_world",
    worldId: "W",
    externalDomainId: "D",
  }).state;
  state = mustApply(state, {
    kind: "create_actor",
    worldId: "W",
    actorId: "counter",
    definition: v0aActorDefinition,
    initialState: { counter: 0 },
    effectDomainId: "D",
    sendTargets: [],
  }).state;
  return state;
}

export function worldWithDeliveredMessage(
  observationId: string,
  payload: { readonly [key: string]: import("../model/state.ts").JsonValue },
): SystemState {
  let state = basicWorld();
  state = mustApply(state, {
    kind: "append_observation",
    observationId,
    source: "v0a-fixture",
    payload,
  }).state;
  state = mustApply(state, {
    kind: "deliver_observation",
    worldId: "W",
    observationId,
    actorId: "counter",
  }).state;
  return state;
}

export function forkedWorldsWithPendingIntent(): SystemState {
  let state = worldWithDeliveredMessage("emit-1", {
    kind: "emit",
    payload: { operation: "demo" },
  });
  state = mustApply(state, {
    kind: "fork_world",
    sourceWorldId: "W",
    childWorldId: "A",
  }).state;
  state = mustApply(state, {
    kind: "fork_world",
    sourceWorldId: "W",
    childWorldId: "B",
  }).state;
  state = mustApply(state, {
    kind: "step_actor",
    worldId: "A",
    actorId: "counter",
  }).state;
  state = mustApply(state, {
    kind: "step_actor",
    worldId: "B",
    actorId: "counter",
  }).state;
  return state;
}

export function intentIdIn(state: SystemState, worldId: string): string {
  const intentId = Object.keys(state.worlds[worldId]?.intents ?? {})[0];
  if (!intentId) throw new Error(`World ${worldId} has no intent`);
  return intentId;
}

export function claimedBranchA(): SystemState {
  let state = forkedWorldsWithPendingIntent();
  const intentId = intentIdIn(state, "A");
  state = mustApply(state, {
    kind: "claim_effect",
    worldId: "A",
    intentId,
    expectedFrontier: 0,
  }).state;
  return state;
}

export function dispatchStartedBranchA(): SystemState {
  let state = claimedBranchA();
  const intentId = intentIdIn(state, "A");
  state = mustApply(state, {
    kind: "mark_dispatch_started",
    worldId: "A",
    intentId,
  }).state;
  return state;
}
