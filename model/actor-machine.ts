import { semanticId } from "./canonical-hash.ts";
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
  if (payload === null || Array.isArray(payload) || typeof payload !== "object") return null;
  const value = payload as Record<string, JsonValue>;
  if (value.kind === "increment" && typeof value.amount === "number") {
    return { kind: "increment", amount: value.amount };
  }
  if (value.kind === "emit" && "payload" in value) {
    return { kind: "emit", payload: value.payload ?? null };
  }
  if (
    value.kind === "send" &&
    typeof value.targetActorId === "string" &&
    "payload" in value
  ) {
    return {
      kind: "send",
      targetActorId: value.targetActorId,
      payload: value.payload ?? null,
    };
  }
  if (value.kind === "burn" && typeof value.cost === "number") {
    return { kind: "burn", cost: value.cost };
  }
  if (value.kind === "fault" && typeof value.message === "string") {
    return { kind: "fault", message: value.message };
  }
  return null;
}

function counterValue(state: JsonValue): number {
  if (state !== null && !Array.isArray(state) && typeof state === "object") {
    const value = (state as Record<string, JsonValue>).counter;
    if (typeof value === "number") return value;
  }
  return 0;
}

function outOfFuel(required: number, available: number): TurnResult {
  return {
    kind: "Fault",
    fault: { kind: "OutOfFuel", required, available },
  };
}

export function evaluateActor(
  definition: ActorDefinition,
  context: TurnContext,
): TurnResult {
  if (
    definition.codeHash !== context.actorCodeHash ||
    definition.runtimeAbiVersion !== context.runtimeAbiVersion
  ) {
    return {
      kind: "Fault",
      fault: {
        kind: "DeterministicFault",
        message: "TurnContext does not match actor definition",
      },
    };
  }

  const message = asCounterMessage(context.inputEnvelope.payload);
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
  if (context.fuel < requiredFuel) return outOfFuel(requiredFuel, context.fuel);

  if (message.kind === "increment") {
    return {
      kind: "Committed",
      delta: {
        newState: { counter: counterValue(context.durableState) + message.amount },
        outgoingMessages: [],
        effectIntents: [],
      },
    };
  }

  if (message.kind === "burn") {
    return {
      kind: "Committed",
      delta: {
        newState: context.durableState,
        outgoingMessages: [],
        effectIntents: [],
      },
    };
  }

  if (message.kind === "emit") {
    const capability = context.capabilityView.find(
      (candidate) =>
        candidate.target.kind === "EffectPort" &&
        candidate.rights.includes("SubmitIntent"),
    );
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
        newState: context.durableState,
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

  const capability = context.capabilityView.find(
    (candidate) =>
      candidate.target.kind === "ActorEndpoint" &&
      candidate.target.actorId === message.targetActorId &&
      candidate.rights.includes("Send"),
  );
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
      newState: context.durableState,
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
