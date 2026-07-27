import {
  InvalidJsonValue,
  semanticId,
  snapshotCanonicalJson,
} from "./canonical-hash.ts";
import {
  isArray,
  ownArrayFind,
  ownArrayIncludes,
} from "./own-array.ts";
import {
  hasOwnDataProperty,
  ownDataProperty,
} from "./runtime-schema.ts";
import type {
  ActorDefinition,
  ActorId,
  CapabilityId,
  DomainId,
  Envelope,
  FaultReason,
  JsonValue,
  WorldCapability,
} from "./state.ts";

export const V0_ACTOR_TURN_FUEL = 10;

export interface TurnContext {
  readonly actorId: ActorId;
  readonly actorCodeHash: string;
  readonly runtimeAbiVersion: string;
  readonly durableState: JsonValue;
  readonly inputEnvelope: Envelope;
  readonly capabilityView: readonly WorldCapability[];
  readonly logicalTime: number;
  readonly prngSeed: string;
  readonly fuel: number;
  readonly configuration: JsonValue;
}

export interface OutgoingMessage {
  readonly targetActorId: ActorId;
  readonly payload: JsonValue;
  readonly capabilityUsed: CapabilityId;
}

export interface ProposedIntent {
  readonly domainId: DomainId;
  readonly payload: JsonValue;
  readonly capabilityUsed: CapabilityId;
}

export interface TurnDelta {
  readonly newState: JsonValue;
  readonly outgoingMessages: readonly OutgoingMessage[];
  readonly effectIntents: readonly ProposedIntent[];
}

export type TurnResult =
  | { readonly kind: "Committed"; readonly delta: TurnDelta }
  | { readonly kind: "Fault"; readonly fault: FaultReason };

type CounterMessage =
  | { readonly kind: "increment"; readonly amount: number }
  | { readonly kind: "emit"; readonly payload: JsonValue }
  | { readonly kind: "send"; readonly targetActorId: ActorId; readonly payload: JsonValue }
  | { readonly kind: "burn"; readonly cost: number }
  | { readonly kind: "fault"; readonly message: string };

function asCounterMessage(payload: JsonValue): CounterMessage | null {
  if (payload === null || isArray(payload) || typeof payload !== "object") return null;
  const kind = ownDataProperty(payload, "kind");
  const amount = ownDataProperty(payload, "amount");
  if (kind === "increment" && typeof amount === "number") {
    return { kind: "increment", amount };
  }
  if (kind === "emit" && hasOwnDataProperty(payload, "payload")) {
    return {
      kind: "emit",
      payload: ownDataProperty(payload, "payload") as JsonValue,
    };
  }
  const targetActorId = ownDataProperty(payload, "targetActorId");
  if (
    kind === "send" &&
    typeof targetActorId === "string" &&
    hasOwnDataProperty(payload, "payload")
  ) {
    return {
      kind: "send",
      targetActorId,
      payload: ownDataProperty(payload, "payload") as JsonValue,
    };
  }
  const cost = ownDataProperty(payload, "cost");
  if (kind === "burn" && typeof cost === "number") {
    return { kind: "burn", cost };
  }
  const message = ownDataProperty(payload, "message");
  if (kind === "fault" && typeof message === "string") {
    return { kind: "fault", message };
  }
  return null;
}

function counterValue(state: JsonValue): number {
  if (state !== null && !isArray(state) && typeof state === "object") {
    const value = ownDataProperty(state, "counter");
    if (typeof value === "number") return value;
  }
  return 0;
}

function contextMismatch(): TurnResult {
  return {
    kind: "Fault",
    fault: {
      kind: "DeterministicFault",
      message: "TurnContext does not match actor definition",
    },
  };
}

function invalidCanonicalInput(): TurnResult {
  return {
    kind: "Fault",
    fault: {
      kind: "DeterministicFault",
      message: "Actor definition or TurnContext is outside canonical JSON",
    },
  };
}

function effectCapability(candidate: unknown): WorldCapability | null {
  if (candidate === null || typeof candidate !== "object") return null;
  const target = ownDataProperty(candidate, "target");
  const rights = ownDataProperty(candidate, "rights");
  if (
    target === null ||
    typeof target !== "object" ||
    ownDataProperty(target, "kind") !== "EffectPort" ||
    typeof ownDataProperty(target, "domainId") !== "string" ||
    !isArray(rights) ||
    !ownArrayIncludes(rights, "SubmitIntent") ||
    typeof ownDataProperty(candidate, "id") !== "string"
  ) {
    return null;
  }
  return candidate as WorldCapability;
}

function sendCapability(
  candidate: unknown,
  targetActorId: string,
): WorldCapability | null {
  if (candidate === null || typeof candidate !== "object") return null;
  const target = ownDataProperty(candidate, "target");
  const rights = ownDataProperty(candidate, "rights");
  if (
    target === null ||
    typeof target !== "object" ||
    ownDataProperty(target, "kind") !== "ActorEndpoint" ||
    ownDataProperty(target, "actorId") !== targetActorId ||
    !isArray(rights) ||
    !ownArrayIncludes(rights, "Send") ||
    typeof ownDataProperty(candidate, "id") !== "string"
  ) {
    return null;
  }
  return candidate as WorldCapability;
}

function outOfFuel(required: number, available: number): TurnResult {
  return {
    kind: "Fault",
    fault: { kind: "OutOfFuel", required, available },
  };
}

export function evaluateActor(
  untrustedDefinition: ActorDefinition,
  untrustedContext: TurnContext,
): TurnResult {
  let definition: ActorDefinition;
  let context: TurnContext;
  try {
    definition = snapshotCanonicalJson(
      untrustedDefinition,
    ) as unknown as ActorDefinition;
    context = snapshotCanonicalJson(
      untrustedContext,
    ) as unknown as TurnContext;
  } catch (error) {
    if (error instanceof InvalidJsonValue) return invalidCanonicalInput();
    throw error;
  }

  const definitionKind = ownDataProperty(definition, "kind");
  const definitionCodeHash = ownDataProperty(definition, "codeHash");
  const definitionRuntimeAbiVersion = ownDataProperty(
    definition,
    "runtimeAbiVersion",
  );
  const actorCodeHash = ownDataProperty(context, "actorCodeHash");
  const runtimeAbiVersion = ownDataProperty(context, "runtimeAbiVersion");
  if (
    definitionKind !== "counter-v1" ||
    typeof definitionCodeHash !== "string" ||
    typeof definitionRuntimeAbiVersion !== "string" ||
    definitionCodeHash !== actorCodeHash ||
    definitionRuntimeAbiVersion !== runtimeAbiVersion
  ) {
    return contextMismatch();
  }

  const inputEnvelope = ownDataProperty(context, "inputEnvelope");
  if (
    inputEnvelope === null ||
    typeof inputEnvelope !== "object" ||
    !hasOwnDataProperty(inputEnvelope, "payload")
  ) {
    return contextMismatch();
  }
  const message = asCounterMessage(
    ownDataProperty(inputEnvelope, "payload") as JsonValue,
  );
  if (!message) {
    return {
      kind: "Fault",
      fault: { kind: "DeterministicFault", message: "Invalid counter-v1 message" },
    };
  }

  if (message.kind === "fault") {
    return {
      kind: "Fault",
      fault: { kind: "DeterministicFault", message: message.message },
    };
  }

  const requiredFuel =
    message.kind === "burn" ? message.cost : message.kind === "increment" ? 1 : 2;
  const fuel = ownDataProperty(context, "fuel");
  if (
    typeof fuel !== "number" ||
    !Number.isSafeInteger(fuel) ||
    fuel < 0
  ) {
    return contextMismatch();
  }
  if (fuel < requiredFuel) return outOfFuel(requiredFuel, fuel);

  const durableState = ownDataProperty(context, "durableState") as JsonValue;
  if (!hasOwnDataProperty(context, "durableState")) return contextMismatch();

  if (message.kind === "increment") {
    return {
      kind: "Committed",
      delta: {
        newState: { counter: counterValue(durableState) + message.amount },
        outgoingMessages: [],
        effectIntents: [],
      },
    };
  }

  if (message.kind === "burn") {
    return {
      kind: "Committed",
      delta: {
        newState: durableState,
        outgoingMessages: [],
        effectIntents: [],
      },
    };
  }

  if (message.kind === "emit") {
    const capabilityView = ownDataProperty(context, "capabilityView");
    const candidate = isArray(capabilityView)
      ? ownArrayFind(
          capabilityView,
          (item) => effectCapability(item) !== null,
        )
      : undefined;
    const capability =
      candidate === undefined ? null : effectCapability(candidate);
    if (!capability || capability.target.kind !== "EffectPort") {
      return {
        kind: "Fault",
        fault: {
          kind: "InvalidCapabilityOperation",
          message: "Actor has no EffectPort/SubmitIntent capability",
        },
      };
    }
    return {
      kind: "Committed",
      delta: {
        newState: durableState,
        outgoingMessages: [],
        effectIntents: [
          {
            domainId: capability.target.domainId,
            payload: message.payload,
            capabilityUsed: capability.id,
          },
        ],
      },
    };
  }

  const capabilityView = ownDataProperty(context, "capabilityView");
  const candidate = isArray(capabilityView)
    ? ownArrayFind(
        capabilityView,
        (item) => sendCapability(item, message.targetActorId) !== null,
      )
    : undefined;
  const capability =
    candidate === undefined
      ? null
      : sendCapability(candidate, message.targetActorId);
  if (!capability) {
    return {
      kind: "Fault",
      fault: {
        kind: "InvalidCapabilityOperation",
        message: `Actor has no Send capability for ${message.targetActorId}`,
      },
    };
  }
  return {
    kind: "Committed",
    delta: {
      newState: durableState,
      outgoingMessages: [
        {
          targetActorId: message.targetActorId,
          payload: message.payload,
          capabilityUsed: capability.id,
        },
      ],
      effectIntents: [],
    },
  };
}

export function turnPrngSeed(
  actorId: ActorId,
  envelopeId: string,
  logicalTime: number,
): string {
  return semanticId("turn-prng", actorId, envelopeId, logicalTime);
}
