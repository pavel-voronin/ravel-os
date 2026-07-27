import assert from "node:assert/strict";
import test from "node:test";
import { evaluateActor, V0_ACTOR_TURN_FUEL } from "../model/actor-machine.ts";
import { apply } from "../model/apply.ts";
import { canonicalize } from "../model/canonical-hash.ts";
import type { Command } from "../model/commands.ts";
import type { TurnContext } from "../model/actor-machine.ts";
import { emptySystemState } from "../model/state.ts";
import {
  basicWorld,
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

test("create_actor ignores an inherited sendTargets iterator", () => {
  const sendTargets = ["missing-target"];
  const command = {
    kind: "create_actor",
    worldId: "W",
    actorId: "array-prototype-actor",
    definition: v0aActorDefinition,
    initialState: { counter: 0 },
    effectDomainId: null,
    sendTargets,
  } as const;
  const commandBytes = canonicalize(command);
  const clean = apply(basicWorld(), command);

  const previousPrototype = Object.getPrototypeOf(sendTargets);
  const pollutedPrototype = Object.create(previousPrototype);
  Object.defineProperty(pollutedPrototype, Symbol.iterator, {
    value: function* emptyIterator() {},
    enumerable: false,
    configurable: true,
  });
  Object.setPrototypeOf(sendTargets, pollutedPrototype);
  let polluted;
  try {
    assert.equal(canonicalize(command), commandBytes);
    polluted = apply(basicWorld(), command);
  } finally {
    Object.setPrototypeOf(sendTargets, previousPrototype);
  }

  assert.deepEqual(clean, {
    kind: "Rejected",
    reason: "UnknownSendTarget:missing-target",
  });
  assert.deepEqual(polluted, clean);
});

test("counter evaluator ignores an inherited rights includes method", () => {
  const state = worldWithDeliveredMessage("prototype-rights", {
    kind: "emit",
    payload: { operation: "prototype-rights" },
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
    prngSeed: "prototype-rights-seed",
    fuel: V0_ACTOR_TURN_FUEL,
    configuration: { sequencer: "single-v0" },
  };
  const rights = context.capabilityView[0]?.rights;
  assert.ok(rights);
  const contextBytes = canonicalize(context);
  const clean = evaluateActor(actor.definition, context);

  const previousPrototype = Object.getPrototypeOf(rights);
  const pollutedPrototype = Object.create(previousPrototype);
  Object.defineProperty(pollutedPrototype, "includes", {
    value: () => false,
    enumerable: false,
    configurable: true,
  });
  Object.setPrototypeOf(rights, pollutedPrototype);
  let polluted;
  try {
    assert.equal(canonicalize(context), contextBytes);
    polluted = evaluateActor(actor.definition, context);
  } finally {
    Object.setPrototypeOf(rights, previousPrototype);
  }

  assert.equal(clean.kind, "Committed");
  assert.deepEqual(polluted, clean);
});

test("command ingress rejects Proxy descriptors before semantic reads", () => {
  const visibleCommand = {
    kind: "append_observation",
    observationId: "visible-id",
    source: "visible-source",
    payload: { visible: true },
  } as const;
  assert.equal(
    canonicalize(visibleCommand),
    '{"kind":"append_observation","observationId":"visible-id","payload":{"visible":true},"source":"visible-source"}',
  );

  const state = basicWorld();
  const stateBytes = canonicalize(state);
  for (const hiddenId of ["hidden-a", "hidden-b"]) {
    let descriptorTrapCalls = 0;
    const proxy = new Proxy(visibleCommand, {
      getOwnPropertyDescriptor(target, key) {
        descriptorTrapCalls += 1;
        const descriptor = Reflect.getOwnPropertyDescriptor(target, key);
        if (
          descriptor &&
          "value" in descriptor &&
          key === "observationId"
        ) {
          return { ...descriptor, value: hiddenId };
        }
        return descriptor;
      },
    });

    assert.throws(
      () => canonicalize(proxy),
      /Proxy objects are outside the JSON domain/,
    );
    assert.deepEqual(apply(state, proxy), {
      kind: "Rejected",
      reason: "InvalidJsonValue",
    });
    assert.equal(descriptorTrapCalls, 0);
    assert.equal(canonicalize(state), stateBytes);
  }
});

test("actor evaluation rejects a Proxy TurnContext before descriptor traps", () => {
  const state = worldWithDeliveredMessage("proxy-turn-context", {
    kind: "increment",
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
    prngSeed: "proxy-turn-context-seed",
    fuel: V0_ACTOR_TURN_FUEL,
    configuration: { sequencer: "single-v0" },
  };
  let descriptorTrapCalls = 0;
  let exposedFuel = V0_ACTOR_TURN_FUEL;
  const proxy = new Proxy(context, {
    getOwnPropertyDescriptor(target, key) {
      descriptorTrapCalls += 1;
      const descriptor = Reflect.getOwnPropertyDescriptor(target, key);
      if (descriptor && "value" in descriptor && key === "fuel") {
        return { ...descriptor, value: exposedFuel };
      }
      return descriptor;
    },
  });

  assert.throws(
    () => canonicalize(proxy),
    /Proxy objects are outside the JSON domain/,
  );
  const first = evaluateActor(actor.definition, proxy);
  exposedFuel = 0;
  const second = evaluateActor(actor.definition, proxy);
  assert.deepEqual(first, second);
  assert.deepEqual(first, {
    kind: "Fault",
    fault: {
      kind: "DeterministicFault",
      message: "Actor definition or TurnContext is outside canonical JSON",
    },
  });
  assert.equal(descriptorTrapCalls, 0);
});
