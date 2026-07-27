import { apply, type Applied } from "../model/apply.ts";
import type { Command } from "../model/commands.ts";
import {
  emptySystemState,
  type ActorDefinition,
  type SystemState,
} from "../model/state.ts";

export const counterDefinition: ActorDefinition = {
  kind: "counter-v1",
  codeHash: "counter-v1-code",
  runtimeAbiVersion: "world-abi-v0",
  defaultFuel: 10,
  supervisorId: null,
};

export function applied(state: SystemState, command: Command): Applied {
  const result = apply(state, command);
  if (result.kind === "Rejected") {
    throw new Error(`${command.kind} rejected: ${result.reason}`);
  }
  return result;
}

export function basicWorld(): SystemState {
  let state = emptySystemState();
  state = applied(state, {
    kind: "create_world",
    worldId: "W",
    externalDomainId: "D",
  }).state;
  state = applied(state, {
    kind: "create_actor",
    worldId: "W",
    actorId: "counter",
    definition: counterDefinition,
    initialState: { counter: 0 },
    effectDomainId: "D",
    sendTargets: [],
  }).state;
  return state;
}

export function forkedWorldsWithPendingIntent(): SystemState {
  let state = basicWorld();
  state = applied(state, {
    kind: "append_observation",
    observationId: "emit-1",
    source: "test",
    payload: { kind: "emit", payload: { operation: "demo" } },
  }).state;
  state = applied(state, {
    kind: "deliver_observation",
    worldId: "W",
    observationId: "emit-1",
    actorId: "counter",
  }).state;
  state = applied(state, {
    kind: "fork_world",
    sourceWorldId: "W",
    childWorldId: "A",
  }).state;
  state = applied(state, {
    kind: "fork_world",
    sourceWorldId: "W",
    childWorldId: "B",
  }).state;
  state = applied(state, {
    kind: "step_actor",
    worldId: "A",
    actorId: "counter",
  }).state;
  state = applied(state, {
    kind: "step_actor",
    worldId: "B",
    actorId: "counter",
  }).state;
  return state;
}
