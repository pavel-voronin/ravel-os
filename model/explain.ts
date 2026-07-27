import type {
  CapabilityId,
  ClaimRecord,
  EffectIntent,
  EvidenceId,
  ExternalEvidence,
  HistoryRecord,
  IntentId,
  JsonValue,
  ObservationId,
  SystemState,
  WorldCapability,
  WorldId,
} from "./state.ts";
import {
  isArray,
  ownArrayFind,
  ownArrayMap,
} from "./own-array.ts";
import {
  ownDataProperty,
  ownRecordValue,
} from "./runtime-schema.ts";

export interface IntentExplanation {
  readonly worldId: WorldId;
  readonly intentId: IntentId;
  readonly actorId: string;
  readonly actorCodeHash: string;
  readonly turnHistoryId: string;
  readonly inputEnvelopeId: string;
  readonly observationId: ObservationId | null;
  readonly observationSource: string | null;
  readonly capabilities: readonly {
    readonly id: CapabilityId;
    readonly target: JsonValue;
    readonly rights: readonly string[];
  }[];
  readonly claim:
    | {
        readonly id: string;
        readonly domainId: string;
        readonly position: number;
      }
    | null;
  readonly outcome:
    | {
        readonly evidenceId: EvidenceId;
        readonly kind: "Succeeded" | "KnownFailure" | "Ambiguous";
        readonly detail: JsonValue;
      }
    | null;
  readonly uncertaintyBoundary: string;
}

function objectValue(value: JsonValue): Record<string, JsonValue> {
  if (value === null || isArray(value) || typeof value !== "object") {
    throw new Error("Expected an object in provenance record");
  }
  return value as Record<string, JsonValue>;
}

function stringValue(value: JsonValue | undefined, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Expected string provenance field: ${field}`);
  }
  return value;
}

function capabilityIds(record: HistoryRecord): readonly CapabilityId[] {
  const data = objectValue(record.data);
  const ids = ownDataProperty(data, "capabilitiesUsed");
  if (!isArray(ids)) return [];
  return ownArrayMap(ids, (id) =>
    stringValue(id as JsonValue, "capabilitiesUsed[]"),
  );
}

function claimForIntent(
  state: SystemState,
  intent: EffectIntent,
): ClaimRecord | null {
  if (intent.status.kind === "Pending") return null;
  return ownRecordValue(state.claims, intent.status.claimId) ?? null;
}

function effectEvidence(
  state: SystemState,
  intent: EffectIntent,
): ExternalEvidence | null {
  if (
    intent.status.kind !== "Succeeded" &&
    intent.status.kind !== "KnownFailure" &&
    intent.status.kind !== "Ambiguous"
  ) {
    return null;
  }
  const evidenceId = intent.status.evidenceId;
  return (
    ownArrayFind(state.evidence, (entry) => entry.id === evidenceId) ?? null
  );
}

function logicalCapability(
  capability: WorldCapability,
): IntentExplanation["capabilities"][number] {
  return {
    id: capability.id,
    target:
      capability.target.kind === "EffectPort"
        ? { kind: "EffectPort", domainId: capability.target.domainId }
        : { kind: "ActorEndpoint", actorId: capability.target.actorId },
    rights: capability.rights,
  };
}

export function explainIntent(
  state: SystemState,
  worldId: WorldId,
  intentId: IntentId,
): IntentExplanation {
  const world = ownRecordValue(state.worlds, worldId);
  if (!world) throw new Error(`Unknown world: ${worldId}`);
  const intent = ownRecordValue(world.intents, intentId);
  if (!intent) throw new Error(`Unknown intent: ${intentId}`);
  const actor = ownRecordValue(world.actors, intent.creatorActorId);
  if (!actor) throw new Error(`Missing creator actor: ${intent.creatorActorId}`);
  const turn = ownRecordValue(state.historyRecords, intent.creatorHistory);
  if (!turn || turn.kind !== "ActorTurnCommitted") {
    throw new Error(`Intent ${intent.id} has no committed creator turn`);
  }
  const turnData = objectValue(turn.data);
  const inputEnvelopeId = stringValue(
    ownDataProperty(turnData, "envelopeId") as JsonValue | undefined,
    "envelopeId",
  );
  const envelope = ownRecordValue(world.envelopes, inputEnvelopeId);
  if (!envelope) throw new Error(`Missing input envelope: ${inputEnvelopeId}`);

  let observationId: ObservationId | null = null;
  let observationSource: string | null = null;
  if (envelope.origin.kind === "ExternalObservation") {
    observationId = envelope.origin.observationId;
    observationSource =
      ownRecordValue(
        state.observations,
        envelope.origin.observationId,
      )?.source ?? null;
  }

  const capabilities = ownArrayMap(capabilityIds(turn), (id) => {
    const capability = ownRecordValue(world.capabilities, id);
    if (!capability) throw new Error(`Missing used capability: ${id}`);
    return logicalCapability(capability);
  });
  const claim = claimForIntent(state, intent);
  const evidence = effectEvidence(state, intent);
  const outcome =
    evidence?.kind === "EffectOutcome"
      ? {
          evidenceId: evidence.id,
          kind: evidence.outcome,
          detail: evidence.detail,
        }
      : null;

  return {
    worldId,
    intentId,
    actorId: actor.id,
    actorCodeHash: actor.definition.codeHash,
    turnHistoryId: turn.id,
    inputEnvelopeId,
    observationId,
    observationSource,
    capabilities,
    claim:
      claim === null
        ? null
        : {
            id: claim.id,
            domainId: claim.domainId,
            position: claim.position,
          },
    outcome,
    uncertaintyBoundary:
      outcome === null
        ? "No external outcome evidence has been recorded."
        : "The receipt is recorded evidence; the model does not claim omniscient knowledge of external reality.",
  };
}
