import type {
  ActorDefinition,
  ActorId,
  DomainId,
  IntentId,
  JsonValue,
  ObservationId,
  WorldId,
} from "./state.ts";

export type Command =
  | {
      readonly kind: "create_world";
      readonly worldId: WorldId;
      readonly externalDomainId: DomainId;
    }
  | {
      readonly kind: "create_actor";
      readonly worldId: WorldId;
      readonly actorId: ActorId;
      readonly definition: ActorDefinition;
      readonly initialState: JsonValue;
      readonly effectDomainId: DomainId | null;
      readonly sendTargets: readonly ActorId[];
    }
  | {
      readonly kind: "append_observation";
      readonly observationId: ObservationId;
      readonly source: string;
      readonly payload: JsonValue;
    }
  | {
      readonly kind: "deliver_observation";
      readonly worldId: WorldId;
      readonly observationId: ObservationId;
      readonly actorId: ActorId;
    }
  | {
      readonly kind: "step_actor";
      readonly worldId: WorldId;
      readonly actorId: ActorId;
      readonly fuel?: number;
    }
  | {
      readonly kind: "fork_world";
      readonly sourceWorldId: WorldId;
      readonly childWorldId: WorldId;
    }
  | {
      readonly kind: "claim_effect";
      readonly worldId: WorldId;
      readonly intentId: IntentId;
      readonly expectedFrontier: number;
    }
  | {
      readonly kind: "mark_dispatch_started";
      readonly worldId: WorldId;
      readonly intentId: IntentId;
    }
  | {
      readonly kind: "record_effect_outcome";
      readonly worldId: WorldId;
      readonly intentId: IntentId;
      readonly outcome: "Succeeded" | "KnownFailure" | "Ambiguous";
      readonly detail: JsonValue;
    }
  | {
      readonly kind: "declare_external_evidence";
      readonly statement: string;
      readonly detail: JsonValue;
    };
