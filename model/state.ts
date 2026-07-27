export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  | JsonPrimitive
  | JsonValue[]
  | { readonly [key: string]: JsonValue };

export type WorldId = string;
export type DomainId = string;
export type ActorId = string;
export type MessageId = string;
export type ObservationId = string;
export type IntentId = string;
export type ClaimId = string;
export type CapabilityId = string;
export type HistoryId = string;
export type EvidenceId = string;
export type StateVersionId = string;

export interface ActorDefinition {
  readonly kind: "counter-v1";
  readonly codeHash: string;
  readonly runtimeAbiVersion: string;
  readonly defaultFuel: number;
  readonly supervisorId: ActorId | null;
}

export type FaultReason =
  | { readonly kind: "OutOfFuel"; readonly required: number; readonly available: number }
  | { readonly kind: "DeterministicFault"; readonly message: string }
  | { readonly kind: "InvalidCapabilityOperation"; readonly message: string };

export interface ActorStateVersion {
  readonly id: StateVersionId;
  readonly content: JsonValue;
  readonly previous: StateVersionId | null;
  readonly createdBy: HistoryId;
}

export interface DeadLetter {
  readonly envelopeId: MessageId;
  readonly fault: FaultReason;
  readonly faultHistory: HistoryId;
}

export interface Actor {
  readonly id: ActorId;
  readonly definition: ActorDefinition;
  status: "Runnable" | "Faulted";
  state: ActorStateVersion;
  readonly inbox: MessageId[];
  readonly deadLetters: DeadLetter[];
  readonly capabilityIds: CapabilityId[];
}

export type EnvelopeOrigin =
  | {
      readonly kind: "ExternalObservation";
      readonly observationId: ObservationId;
      readonly deliveryHistory: HistoryId;
    }
  | {
      readonly kind: "ActorTurn";
      readonly turnHistory: HistoryId;
      readonly senderActorId: ActorId;
    }
  | {
      readonly kind: "SystemFault";
      readonly faultHistory: HistoryId;
      readonly failedEnvelopeId: MessageId;
    };

export interface Envelope {
  readonly id: MessageId;
  readonly targetActorId: ActorId;
  readonly payload: JsonValue;
  readonly origin: EnvelopeOrigin;
}

export type CapabilityTarget =
  | { readonly kind: "EffectPort"; readonly domainId: DomainId }
  | { readonly kind: "ActorEndpoint"; readonly actorId: ActorId };

export interface WorldCapability {
  readonly id: CapabilityId;
  readonly worldDomain: WorldId;
  readonly holderActorId: ActorId;
  readonly target: CapabilityTarget;
  readonly rights: readonly ("SubmitIntent" | "Send")[];
  readonly parentCapabilityId: CapabilityId | null;
  readonly createdBy: HistoryId;
}

export type IntentStatus =
  | { readonly kind: "Pending" }
  | { readonly kind: "Reserved"; readonly claimId: ClaimId; readonly position: number }
  | { readonly kind: "DispatchStarted"; readonly claimId: ClaimId; readonly position: number }
  | {
      readonly kind: "Succeeded" | "KnownFailure" | "Ambiguous";
      readonly claimId: ClaimId;
      readonly position: number;
      readonly evidenceId: EvidenceId;
    }
  | {
      readonly kind: "CanceledBeforeDispatch";
      readonly claimId: ClaimId;
      readonly position: number;
    };

export interface EffectIntent {
  readonly id: IntentId;
  readonly creatorActorId: ActorId;
  readonly creatorHistory: HistoryId;
  readonly domainId: DomainId;
  readonly payload: JsonValue;
  status: IntentStatus;
}

export interface World {
  readonly id: WorldId;
  readonly parentWorldId: WorldId | null;
  readonly forkedAt: HistoryId | null;
  readonly externalDomainId: DomainId;
  externalCursor: number;
  logicalTime: number;
  readonly actors: Record<ActorId, Actor>;
  readonly envelopes: Record<MessageId, Envelope>;
  readonly capabilities: Record<CapabilityId, WorldCapability>;
  readonly intents: Record<IntentId, EffectIntent>;
  readonly history: HistoryId[];
  historyHead: HistoryId;
}

export interface ExternalDomain {
  readonly id: DomainId;
  currentFrontier: number;
}

export interface ExternalObservation {
  readonly id: ObservationId;
  readonly source: string;
  readonly payload: JsonValue;
  readonly evidenceId: EvidenceId;
}

export interface ClaimRecord {
  readonly id: ClaimId;
  readonly domainId: DomainId;
  readonly position: number;
  readonly worldId: WorldId;
  readonly intentId: IntentId;
  readonly createdBy: HistoryId;
}

export type ExternalEvidence =
  | {
      readonly id: EvidenceId;
      readonly kind: "Observation";
      readonly observationId: ObservationId;
      readonly source: string;
    }
  | {
      readonly id: EvidenceId;
      readonly kind: "EffectOutcome";
      readonly claimId: ClaimId;
      readonly outcome: "Succeeded" | "KnownFailure" | "Ambiguous";
      readonly detail: JsonValue;
    }
  | {
      readonly id: EvidenceId;
      readonly kind: "OperatorDeclaration";
      readonly statement: string;
      readonly detail: JsonValue;
    };

export interface HistoryRecord {
  readonly id: HistoryId;
  readonly kind:
    | "CreateWorld"
    | "CreateActor"
    | "DeliverObservation"
    | "ActorTurnCommitted"
    | "ActorTurnFaulted"
    | "ForkWorld"
    | "ClaimEffect"
    | "DispatchStarted"
    | "EffectOutcome";
  readonly worldId: WorldId;
  readonly parent: HistoryId | null;
  readonly data: JsonValue;
}

export interface SystemState {
  readonly worlds: Record<WorldId, World>;
  readonly externalDomains: Record<DomainId, ExternalDomain>;
  readonly observations: Record<ObservationId, ExternalObservation>;
  readonly claims: Record<ClaimId, ClaimRecord>;
  readonly evidence: ExternalEvidence[];
  readonly historyRecords: Record<HistoryId, HistoryRecord>;
}

export function emptySystemState(): SystemState {
  return {
    worlds: {},
    externalDomains: {},
    observations: {},
    claims: {},
    evidence: [],
    historyRecords: {},
  };
}

export function cloneSystemState(state: SystemState): SystemState {
  return structuredClone(state);
}
