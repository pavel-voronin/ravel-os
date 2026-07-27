import assert from "node:assert/strict";
import { apply } from "../model/apply.ts";
import {
  evaluateActor,
  type TurnContext,
  V0_ACTOR_TURN_FUEL,
} from "../model/actor-machine.ts";
import { canonicalize } from "../model/canonical-hash.ts";
import type { Command } from "../model/commands.ts";
import { explore } from "../model/explorer.ts";
import {
  basicWorld,
  claimedBranchA,
  dispatchStartedBranchA,
  forkedWorldsWithPendingIntent,
  intentIdIn,
  v0aActorDefinition,
  worldWithDeliveredMessage,
} from "../fixtures/v0a.ts";
import type { SystemState } from "../model/state.ts";

const maximumDepth = 4;
const initial = forkedWorldsWithPendingIntent();
const intentId = intentIdIn(initial, "A");

function commandsFor(state: SystemState): readonly Command[] {
  const commands: Command[] = [];
  for (const worldId of ["A", "B"] as const) {
    const world = state.worlds[worldId];
    const intent = world?.intents[intentId];
    if (!world || !intent) continue;
    switch (intent.status.kind) {
      case "Pending":
        commands.push({
          kind: "claim_effect",
          worldId,
          intentId,
          expectedFrontier: world.externalCursor,
        });
        break;
      case "Reserved":
        commands.push({
          kind: "mark_dispatch_started",
          worldId,
          intentId,
        });
        break;
      case "DispatchStarted":
        for (const outcome of [
          "Succeeded",
          "KnownFailure",
          "Ambiguous",
        ] as const) {
          commands.push({
            kind: "record_effect_outcome",
            worldId,
            intentId,
            outcome,
            detail: { explorer: outcome },
          });
        }
        break;
      default:
        break;
    }
  }
  return commands;
}

const result = explore(initial, (state) => commandsFor(state), maximumDepth);

const reservedOwner = claimedBranchA();
const reservedIntentId = intentIdIn(reservedOwner, "A");
const forkAfterReservation = explore(
  reservedOwner,
  (state) => {
    if (!state.worlds.C) {
      return [
        {
          kind: "fork_world",
          sourceWorldId: "A",
          childWorldId: "C",
        },
      ];
    }
    return (["A", "C"] as const).map(
      (worldId): Command => ({
        kind: "mark_dispatch_started",
        worldId,
        intentId: reservedIntentId,
      }),
    );
  },
  2,
);
const childDispatchRejections = forkAfterReservation.rejections.filter(
  ({ command, rejection }) =>
    command.kind === "mark_dispatch_started" &&
    command.worldId === "C" &&
    rejection.reason === "ClaimOwnershipMismatch",
);
assert.equal(childDispatchRejections.length, 1);

const dispatchedOwner = dispatchStartedBranchA();
const dispatchedIntentId = intentIdIn(dispatchedOwner, "A");
const forkAfterDispatch = explore(
  dispatchedOwner,
  (state) => {
    if (!state.worlds.C) {
      return [
        {
          kind: "fork_world",
          sourceWorldId: "A",
          childWorldId: "C",
        },
      ];
    }
    return (["A", "C"] as const).flatMap((worldId) =>
      (["Succeeded", "KnownFailure", "Ambiguous"] as const).map(
        (outcome): Command => ({
          kind: "record_effect_outcome",
          worldId,
          intentId: dispatchedIntentId,
          outcome,
          detail: { explorer: "fork-after-dispatch", outcome },
        }),
      ),
    );
  },
  2,
);
const childOutcomeRejections = forkAfterDispatch.rejections.filter(
  ({ command, rejection }) =>
    command.kind === "record_effect_outcome" &&
    command.worldId === "C" &&
    rejection.reason === "ClaimOwnershipMismatch",
);
assert.equal(childOutcomeRejections.length, 3);

const sparsePayload = new Array(1);
const jsonDomainCommands = [
  Number.NaN,
  Number.POSITIVE_INFINITY,
  undefined,
  sparsePayload,
].map(
  (payload, index) =>
    ({
      kind: "append_observation",
      observationId: `invalid-json-${index}`,
      source: "bounded-json-domain",
      payload,
    }) as unknown as Command,
);
const jsonDomain = explore(basicWorld(), () => jsonDomainCommands, 1);
assert.equal(jsonDomain.stats.exploredTransitions, jsonDomainCommands.length);
assert.equal(jsonDomain.rejections.length, jsonDomainCommands.length);
assert.ok(
  jsonDomain.rejections.every(
    ({ rejection }) => rejection.reason === "InvalidJsonValue",
  ),
);

const fuelPolicyInitial = worldWithDeliveredMessage("bounded-fuel-policy", {
  kind: "increment",
  amount: 1,
});
const fuelPolicyCommands = [
  {
    kind: "step_actor",
    worldId: "W",
    actorId: "counter",
  },
  {
    kind: "step_actor",
    worldId: "W",
    actorId: "counter",
    fuel: 0,
  } as never,
] satisfies readonly Command[];
const fuelPolicy = explore(fuelPolicyInitial, () => fuelPolicyCommands, 1);
const fuelOverrideRejections = fuelPolicy.rejections.filter(
  ({ rejection }) => rejection.reason === "CallerControlledFuel",
);
assert.equal(fuelPolicy.stats.exploredTransitions, 2);
assert.equal(fuelOverrideRejections.length, 1);
assert.equal(fuelPolicy.visited.length, 2);

function withPrototypeKind<T>(kind: string, operation: () => T): T {
  const previous = Object.getOwnPropertyDescriptor(Object.prototype, "kind");
  Object.defineProperty(Object.prototype, "kind", {
    value: kind,
    enumerable: false,
    configurable: true,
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

function withArrayPrototypeProperty<T>(
  array: readonly unknown[],
  key: PropertyKey,
  value: unknown,
  operation: () => T,
): T {
  const previousPrototype = Object.getPrototypeOf(array);
  const pollutedPrototype = Object.create(previousPrototype);
  Object.defineProperty(pollutedPrototype, key, {
    value,
    enumerable: false,
    configurable: true,
  });
  Object.setPrototypeOf(array, pollutedPrototype);
  try {
    return operation();
  } finally {
    Object.setPrototypeOf(array, previousPrototype);
  }
}

const prototypeCommandState = worldWithDeliveredMessage(
  "bounded-prototype-command",
  { kind: "increment", amount: 1 },
);
const prototypeCommand = {
  worldId: "W",
  actorId: "counter",
} as unknown as Command;
const prototypeCommandBytes = canonicalize(prototypeCommand);
const cleanPrototypeCommand = apply(prototypeCommandState, prototypeCommand);
const pollutedPrototypeCommand = withPrototypeKind("step_actor", () => {
  assert.equal(canonicalize(prototypeCommand), prototypeCommandBytes);
  return apply(prototypeCommandState, prototypeCommand);
});
assert.deepEqual(pollutedPrototypeCommand, cleanPrototypeCommand);
assert.deepEqual(cleanPrototypeCommand, {
  kind: "Rejected",
  reason: "UnknownCommand:undefined",
});

const prototypeActorState = worldWithDeliveredMessage(
  "bounded-prototype-actor",
  { amount: 1 },
);
const stepActor: Command = {
  kind: "step_actor",
  worldId: "W",
  actorId: "counter",
};
const cleanPrototypeActor = apply(prototypeActorState, stepActor);
const pollutedPrototypeActor = withPrototypeKind("increment", () =>
  apply(prototypeActorState, stepActor),
);
assert.equal(
  canonicalize(pollutedPrototypeActor),
  canonicalize(cleanPrototypeActor),
);
assert.equal(cleanPrototypeActor.kind, "Applied");
if (cleanPrototypeActor.kind === "Applied") {
  assert.equal(cleanPrototypeActor.state.worlds.W?.actors.counter?.status, "Faulted");
}

const sendTargets = ["missing-target"];
const arrayPrototypeCommand: Command = {
  kind: "create_actor",
  worldId: "W",
  actorId: "array-prototype-actor",
  definition: v0aActorDefinition,
  initialState: { counter: 0 },
  effectDomainId: null,
  sendTargets,
};
const arrayPrototypeCommandBytes = canonicalize(arrayPrototypeCommand);
const cleanArrayPrototypeCommand = apply(
  basicWorld(),
  arrayPrototypeCommand,
);
const pollutedArrayPrototypeCommand = withArrayPrototypeProperty(
  sendTargets,
  Symbol.iterator,
  function* emptyIterator() {},
  () => {
    assert.equal(
      canonicalize(arrayPrototypeCommand),
      arrayPrototypeCommandBytes,
    );
    return apply(basicWorld(), arrayPrototypeCommand);
  },
);
assert.deepEqual(cleanArrayPrototypeCommand, {
  kind: "Rejected",
  reason: "UnknownSendTarget:missing-target",
});
assert.deepEqual(
  pollutedArrayPrototypeCommand,
  cleanArrayPrototypeCommand,
);

const arrayPrototypeActorState = worldWithDeliveredMessage(
  "bounded-array-prototype-rights",
  {
    kind: "emit",
    payload: { explorer: "array-prototype-rights" },
  },
);
const arrayPrototypeWorld = arrayPrototypeActorState.worlds.W;
const arrayPrototypeActor = arrayPrototypeWorld?.actors.counter;
const arrayPrototypeEnvelopeId = arrayPrototypeActor?.inbox[0];
const arrayPrototypeEnvelope = arrayPrototypeEnvelopeId
  ? arrayPrototypeWorld?.envelopes[arrayPrototypeEnvelopeId]
  : undefined;
assert.ok(arrayPrototypeWorld);
assert.ok(arrayPrototypeActor);
assert.ok(arrayPrototypeEnvelope);
const arrayPrototypeContext: TurnContext = {
  actorId: arrayPrototypeActor.id,
  actorCodeHash: arrayPrototypeActor.definition.codeHash,
  runtimeAbiVersion: arrayPrototypeActor.definition.runtimeAbiVersion,
  durableState: arrayPrototypeActor.state.content,
  inputEnvelope: arrayPrototypeEnvelope,
  capabilityView: arrayPrototypeActor.capabilityIds.map(
    (capabilityId) => arrayPrototypeWorld.capabilities[capabilityId]!,
  ),
  logicalTime: arrayPrototypeWorld.logicalTime,
  prngSeed: "bounded-array-prototype-rights-seed",
  fuel: V0_ACTOR_TURN_FUEL,
  configuration: { sequencer: "single-v0" },
};
const arrayPrototypeRights =
  arrayPrototypeContext.capabilityView[0]?.rights;
assert.ok(arrayPrototypeRights);
const arrayPrototypeContextBytes = canonicalize(arrayPrototypeContext);
const cleanArrayPrototypeActor = evaluateActor(
  arrayPrototypeActor.definition,
  arrayPrototypeContext,
);
const pollutedArrayPrototypeActor = withArrayPrototypeProperty(
  arrayPrototypeRights,
  "includes",
  () => false,
  () => {
    assert.equal(
      canonicalize(arrayPrototypeContext),
      arrayPrototypeContextBytes,
    );
    return evaluateActor(
      arrayPrototypeActor.definition,
      arrayPrototypeContext,
    );
  },
);
assert.equal(cleanArrayPrototypeActor.kind, "Committed");
assert.deepEqual(
  pollutedArrayPrototypeActor,
  cleanArrayPrototypeActor,
);

console.log("V0A bounded exploration");
console.log("------------------------");
console.log("Configuration: 2 worlds, 1 domain, 1 shared intent, 3 outcomes");
console.log(`Maximum depth: ${maximumDepth}`);
console.log(`Reachable states: ${result.visited.length}`);
console.log(`Explored transitions: ${result.stats.exploredTransitions}`);
console.log(`Rejected transitions: ${result.stats.rejectedTransitions}`);
console.log(`Deduplicated states: ${result.stats.deduplicatedStates}`);
console.log(`Invariant violations: ${result.stats.invariantViolations}`);
console.log(
  `Scope: all states of this finite configuration through depth ${maximumDepth}; no global proof is claimed.`,
);
console.log("");
console.log("V0A adversarial fork-after-claim subspace");
console.log("-----------------------------------------");
console.log(
  `Reservation subspace: ${forkAfterReservation.stats.exploredTransitions} transitions, ${childDispatchRejections.length} child dispatch ownership rejection`,
);
console.log(
  `Dispatch subspace: ${forkAfterDispatch.stats.exploredTransitions} transitions, ${childOutcomeRejections.length} child outcome ownership rejections`,
);
console.log(
  "Scope: one owner, one post-claim child, and three outcomes through depth 2; no global proof is claimed.",
);
console.log("");
console.log("V0A adversarial JSON-domain subspace");
console.log("------------------------------------");
console.log(
  `JSON-domain subspace: ${jsonDomain.stats.exploredTransitions} transitions, ${jsonDomain.rejections.length} invalid-value rejections`,
);
console.log(
  "Scope: NaN, Infinity, undefined, and a sparse array at observation ingress; no global proof is claimed.",
);
console.log("");
console.log("V0A adversarial fuel-policy subspace");
console.log("------------------------------------");
console.log(
  `Fuel-policy subspace: ${fuelPolicy.stats.exploredTransitions} transitions, ${fuelOverrideRejections.length} caller-override rejection`,
);
console.log(
  "Scope: one increment message with trusted actor fuel versus one injected per-turn override; no global proof is claimed.",
);
console.log("");
console.log("V0A adversarial prototype-semantics subspace");
console.log("--------------------------------------------");
console.log(
  "Prototype subspace: 8 evaluations, 4 prototype-stable result pairs",
);
console.log(
  "Scope: one missing command discriminant, one missing actor-message discriminant, one command operand array, and one evaluator rights array, each under clean and polluted prototypes; no global proof is claimed.",
);

if (result.stats.invariantViolations !== 0) process.exitCode = 1;
