import assert from "node:assert/strict";
import test from "node:test";
import { evaluateActor, V0_ACTOR_TURN_FUEL } from "../model/actor-machine.ts";
import { apply } from "../model/apply.ts";
import { canonicalize } from "../model/canonical-hash.ts";
import type { Command } from "../model/commands.ts";
import type { TurnContext } from "../model/actor-machine.ts";
import { emptySystemState } from "../model/state.ts";
import {
  v0aActorDefinition,
  worldWithDeliveredMessage,
} from "../fixtures/v0a.ts";

function withPrototypeKind<T>(kind: string, operation: () => T): T {
  const previous = Object.getOwnPropertyDescriptor(Object.prototype, "kind");
  Object.defineProperty(Object.prototype, "kind", {
    value: kind,
    enumerable: false,
    configurable: true,
    writable: true,
  });
  try {
    return operation();
  } finally {
    if (previous) {
      Object.defineProperty(Object.prototype, "kind", previous);
    } else {
      Reflect.deleteProperty(Object.prototype, "kind");
    }
  }
}

test("counter evaluator ignores an inherited message discriminant", () => {
  const state = worldWithDeliveredMessage("prototype-evaluator", {
    amount: 1,
  });
  const world = state.worlds.W;
  const actor = world?.actors.counter;
  const envelopeId = actor?.inbox[0];
  const envelope = envelopeId ? world?.envelopes[envelopeId] : undefined;
  assert.ok(world);
  assert.ok(actor);
  assert.ok(envelope);

  const context: TurnContext = {
    actorId: actor.id,
    actorCodeHash: actor.definition.codeHash,
    runtimeAbiVersion: actor.definition.runtimeAbiVersion,
    durableState: actor.state.content,
    inputEnvelope: envelope,
    capabilityView: actor.capabilityIds.map(
      (capabilityId) => world.capabilities[capabilityId]!,
    ),
    logicalTime: world.logicalTime,
    prngSeed: "fixed-test-seed",
    fuel: V0_ACTOR_TURN_FUEL,
    configuration: { sequencer: "single-v0" },
  };
  const payloadBytes = canonicalize(context.inputEnvelope.payload);
  const clean = evaluateActor(v0aActorDefinition, context);
  const polluted = withPrototypeKind("increment", () => {
    assert.equal(canonicalize(context.inputEnvelope.payload), payloadBytes);
    return evaluateActor(v0aActorDefinition, context);
  });

  assert.deepEqual(clean, polluted);
  assert.deepEqual(clean, {
    kind: "Fault",
    fault: {
      kind: "DeterministicFault",
      message: "Invalid counter-v1 message",
    },
  });
});

test("public command dispatch ignores an inherited command discriminant", () => {
  const state = worldWithDeliveredMessage("prototype-command", {
    kind: "increment",
    amount: 1,
  });
  const command = {
    worldId: "W",
    actorId: "counter",
  } as unknown as Command;
  const commandBytes = canonicalize(command);
  const stateBytes = canonicalize(state);

  const clean = apply(state, command);
  const polluted = withPrototypeKind("step_actor", () => {
    assert.equal(canonicalize(command), commandBytes);
    return apply(state, command);
  });

  assert.deepEqual(clean, {
    kind: "Rejected",
    reason: "UnknownCommand:undefined",
  });
  assert.deepEqual(polluted, clean);
  assert.equal(canonicalize(state), stateBytes);
});

test("public commands require every operand to be an own data property", () => {
  const state = worldWithDeliveredMessage("prototype-operand", {
    kind: "increment",
    amount: 1,
  });
  const command = {
    kind: "step_actor",
    actorId: "counter",
  } as unknown as Command;

  const clean = apply(state, command);
  const polluted = withPrototypeKind("unrelated", () => {
    const previous = Object.getOwnPropertyDescriptor(
      Object.prototype,
      "worldId",
    );
    Object.defineProperty(Object.prototype, "worldId", {
      value: "W",
      enumerable: false,
      configurable: true,
    });
    try {
      return apply(state, command);
    } finally {
      if (previous) {
        Object.defineProperty(Object.prototype, "worldId", previous);
      } else {
        Reflect.deleteProperty(Object.prototype, "worldId");
      }
    }
  });

  assert.deepEqual(clean, { kind: "Rejected", reason: "InvalidCommand" });
  assert.deepEqual(polluted, clean);
});

test("record identifiers cannot alias Object.prototype properties", () => {
  const createdWorld = apply(emptySystemState(), {
    kind: "create_world",
    worldId: "__proto__",
    externalDomainId: "constructor",
  });
  assert.equal(createdWorld.kind, "Applied");
  if (createdWorld.kind !== "Applied") return;
  assert.ok(Object.hasOwn(createdWorld.state.worlds, "__proto__"));
  assert.ok(Object.hasOwn(createdWorld.state.externalDomains, "constructor"));

  const createdActor = apply(createdWorld.state, {
    kind: "create_actor",
    worldId: "__proto__",
    actorId: "toString",
    definition: v0aActorDefinition,
    initialState: { counter: 0 },
    effectDomainId: "constructor",
    sendTargets: [],
  });
  assert.equal(createdActor.kind, "Applied");
  if (createdActor.kind !== "Applied") return;
  const world = Object.getOwnPropertyDescriptor(
    createdActor.state.worlds,
    "__proto__",
  )?.value;
  assert.ok(world);
  assert.ok(Object.hasOwn(world.actors, "toString"));
});
