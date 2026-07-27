import type { ClaimId, IntentStatus, SystemState } from "./state.ts";
import {
  assertSystemStateShape,
  ownDataProperty,
  ownRecordValue,
  SchemaViolation,
} from "./runtime-schema.ts";

export class InvariantViolation extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvariantViolation";
  }
}

function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new InvariantViolation(message);
}

function claimIdOf(status: IntentStatus): ClaimId | null {
  return status.kind === "Pending" ? null : status.claimId;
}

function recordDataString(
  state: SystemState,
  historyId: string,
  field: string,
): string | null {
  const data = ownRecordValue(state.historyRecords, historyId)?.data;
  if (data === null || Array.isArray(data) || typeof data !== "object") return null;
  const value = ownDataProperty(data, field);
  return typeof value === "string" ? value : null;
}

function worldHasIntentHistory(
  state: SystemState,
  worldHistory: readonly string[],
  kind: "DispatchStarted" | "EffectOutcome",
  intentId: string,
): boolean {
  return worldHistory.some(
    (historyId) =>
      ownRecordValue(state.historyRecords, historyId)?.kind === kind &&
      recordDataString(state, historyId, "intentId") === intentId,
  );
}

export function assertSystemInvariants(state: SystemState): void {
  try {
    assertSystemStateShape(state);
  } catch (error) {
    if (error instanceof SchemaViolation) {
      throw new InvariantViolation(error.message);
    }
    throw error;
  }
  const evidenceIds = new Set<string>();
  const outcomeEvidenceClaims = new Set<string>();
  for (const evidence of state.evidence) {
    invariant(!evidenceIds.has(evidence.id), `Duplicate evidence ${evidence.id}`);
    evidenceIds.add(evidence.id);
    if (evidence.kind === "EffectOutcome") {
      invariant(
        !outcomeEvidenceClaims.has(evidence.claimId),
        `Claim ${evidence.claimId} has multiple outcome evidence records`,
      );
      outcomeEvidenceClaims.add(evidence.claimId);
    }
  }

  for (const observation of Object.values(state.observations)) {
    invariant(
      evidenceIds.has(observation.evidenceId),
      `Observation ${observation.id} has no evidence`,
    );
  }

  const positions = new Set<string>();
  const maximumClaimByDomain = new Map<string, number>();
  for (const claim of Object.values(state.claims)) {
    const positionKey = `${claim.domainId}:${claim.position}`;
    invariant(!positions.has(positionKey), `Duplicate frontier claim ${positionKey}`);
    positions.add(positionKey);
    maximumClaimByDomain.set(
      claim.domainId,
      Math.max(maximumClaimByDomain.get(claim.domainId) ?? 0, claim.position),
    );

    const domain = ownRecordValue(state.externalDomains, claim.domainId);
    invariant(domain, `Claim ${claim.id} references missing domain`);
    invariant(
      domain.currentFrontier >= claim.position,
      `Claim ${claim.id} is beyond its domain frontier`,
    );
    const world = ownRecordValue(state.worlds, claim.worldId);
    invariant(world, `Claim ${claim.id} references missing world`);
    invariant(
      world.externalCursor >= claim.position,
      `Claim ${claim.id} was not incorporated by its winning world`,
    );
    const intent = ownRecordValue(world.intents, claim.intentId);
    invariant(intent, `Claim ${claim.id} references missing intent`);
    invariant(
      claimIdOf(intent.status) === claim.id,
      `Claim ${claim.id} is not installed on its intent`,
    );
    invariant(
      ownRecordValue(state.historyRecords, claim.createdBy),
      `Claim ${claim.id} has no creator history`,
    );
  }
  for (const domain of Object.values(state.externalDomains)) {
    invariant(
      domain.currentFrontier === (maximumClaimByDomain.get(domain.id) ?? 0),
      `Domain ${domain.id} frontier has no matching claim`,
    );
  }

  const dispatchClaims = new Set<string>();
  const outcomeClaims = new Set<string>();
  for (const history of Object.values(state.historyRecords)) {
    if (history.kind !== "DispatchStarted" && history.kind !== "EffectOutcome") {
      continue;
    }
    const claimId = recordDataString(state, history.id, "claimId");
    invariant(claimId !== null, `${history.kind} ${history.id} has no claim`);
    const claim = ownRecordValue(state.claims, claimId);
    invariant(claim, `${history.kind} ${history.id} references missing claim`);
    invariant(
      history.worldId === claim.worldId,
      `${history.kind} ${history.id} was recorded outside claim owner`,
    );
    invariant(
      recordDataString(state, history.id, "intentId") === claim.intentId,
      `${history.kind} ${history.id} references the wrong intent`,
    );
    const seen =
      history.kind === "DispatchStarted" ? dispatchClaims : outcomeClaims;
    invariant(
      !seen.has(claimId),
      `Claim ${claimId} has multiple ${history.kind} records`,
    );
    seen.add(claimId);
  }

  for (const world of Object.values(state.worlds)) {
    const domain = ownRecordValue(
      state.externalDomains,
      world.externalDomainId,
    );
    invariant(domain, `World ${world.id} references missing external domain`);
    invariant(
      world.externalCursor <= domain.currentFrontier,
      `World ${world.id} cursor exceeds external frontier`,
    );
    invariant(world.history.length > 0, `World ${world.id} has empty history`);
    invariant(
      world.history.at(-1) === world.historyHead,
      `World ${world.id} head is not its latest history record`,
    );
    for (const historyId of world.history) {
      invariant(
        ownRecordValue(state.historyRecords, historyId),
        `World ${world.id} references missing history ${historyId}`,
      );
    }

    for (const capability of Object.values(world.capabilities)) {
      invariant(
        capability.worldDomain === world.id,
        `Capability ${capability.id} escaped authority domain`,
      );
      const holder = ownRecordValue(world.actors, capability.holderActorId);
      invariant(holder, `Capability ${capability.id} has missing holder`);
      invariant(
        holder.capabilityIds.includes(capability.id),
        `Capability ${capability.id} is absent from holder table`,
      );
      invariant(
        ownRecordValue(state.historyRecords, capability.createdBy),
        `Capability ${capability.id} has no creator history`,
      );
      invariant(
        capability.rights.length > 0 &&
          capability.rights.every(
            (right) => right === "SubmitIntent" || right === "Send",
          ),
        `Capability ${capability.id} contains an unknown or empty right set`,
      );
      if (capability.target.kind === "EffectPort") {
        invariant(
          capability.rights.every((right) => right === "SubmitIntent"),
          `EffectPort capability ${capability.id} has incompatible rights`,
        );
        invariant(
          ownRecordValue(
            state.externalDomains,
            capability.target.domainId,
          ),
          `Capability ${capability.id} targets missing effect domain`,
        );
      } else {
        invariant(
          capability.rights.every((right) => right === "Send"),
          `ActorEndpoint capability ${capability.id} has incompatible rights`,
        );
        invariant(
          ownRecordValue(world.actors, capability.target.actorId),
          `Capability ${capability.id} targets missing actor`,
        );
      }
      if (capability.parentCapabilityId !== null) {
        const parent = ownRecordValue(
          world.capabilities,
          capability.parentCapabilityId,
        );
        invariant(parent, `Capability ${capability.id} has missing parent`);
        invariant(
          capability.rights.every((right) => parent.rights.includes(right)),
          `Capability ${capability.id} amplifies its parent rights`,
        );
      }
    }

    for (const actor of Object.values(world.actors)) {
      invariant(
        ownRecordValue(state.historyRecords, actor.state.createdBy),
        `Actor ${actor.id} state has no creator history`,
      );
      for (const capabilityId of actor.capabilityIds) {
        invariant(
          ownRecordValue(world.capabilities, capabilityId),
          `Actor ${actor.id} references missing capability`,
        );
      }
      for (const envelopeId of actor.inbox) {
        const envelope = ownRecordValue(world.envelopes, envelopeId);
        invariant(envelope, `Actor ${actor.id} inbox references missing envelope`);
        invariant(
          envelope.targetActorId === actor.id,
          `Envelope ${envelope.id} is in the wrong inbox`,
        );
      }
      for (const deadLetter of actor.deadLetters) {
        invariant(
          ownRecordValue(world.envelopes, deadLetter.envelopeId),
          `Dead letter references missing envelope ${deadLetter.envelopeId}`,
        );
        invariant(
          ownRecordValue(
            state.historyRecords,
            deadLetter.faultHistory,
          )?.kind === "ActorTurnFaulted",
          `Dead letter ${deadLetter.envelopeId} has no fault history`,
        );
        invariant(
          recordDataString(state, deadLetter.faultHistory, "stateBefore") ===
            actor.state.id,
          `Faulted actor ${actor.id} installed a partial state delta`,
        );
      }
    }

    for (const envelope of Object.values(world.envelopes)) {
      invariant(
        ownRecordValue(world.actors, envelope.targetActorId),
        `Envelope ${envelope.id} targets missing actor`,
      );
      if (envelope.origin.kind === "ExternalObservation") {
        invariant(
          ownRecordValue(
            state.observations,
            envelope.origin.observationId,
          ),
          `Envelope ${envelope.id} references missing observation`,
        );
        invariant(
          ownRecordValue(
            state.historyRecords,
            envelope.origin.deliveryHistory,
          ),
          `Envelope ${envelope.id} has no delivery history`,
        );
      } else {
        const historyId =
          envelope.origin.kind === "ActorTurn"
            ? envelope.origin.turnHistory
            : envelope.origin.faultHistory;
        invariant(
          ownRecordValue(state.historyRecords, historyId),
          `Envelope ${envelope.id} has no creator history`,
        );
      }
    }

    for (const intent of Object.values(world.intents)) {
      invariant(
        ownRecordValue(
          state.historyRecords,
          intent.creatorHistory,
        )?.kind ===
          "ActorTurnCommitted",
        `Intent ${intent.id} has no committed creator turn`,
      );
      invariant(
        ownRecordValue(state.externalDomains, intent.domainId),
        `Intent ${intent.id} targets missing domain`,
      );
      const claimId = claimIdOf(intent.status);
      if (intent.status.kind !== "Pending") {
        const claim = ownRecordValue(state.claims, intent.status.claimId);
        invariant(claim, `Intent ${intent.id} has missing claim`);
        invariant(
          claim.intentId === intent.id &&
            claim.domainId === intent.domainId &&
            claim.position === intent.status.position,
          `Intent ${intent.id} has inconsistent claim provenance`,
        );
      }
      if (
        intent.status.kind === "DispatchStarted" ||
        intent.status.kind === "Succeeded" ||
        intent.status.kind === "KnownFailure" ||
        intent.status.kind === "Ambiguous"
      ) {
        invariant(
          worldHasIntentHistory(
            state,
            world.history,
            "DispatchStarted",
            intent.id,
          ),
          `Intent ${intent.id} reached dispatch without DispatchStarted history`,
        );
      }
      if (
        intent.status.kind === "Succeeded" ||
        intent.status.kind === "KnownFailure" ||
        intent.status.kind === "Ambiguous"
      ) {
        const evidenceId = intent.status.evidenceId;
        const outcomeClaimId = intent.status.claimId;
        const outcomeKind = intent.status.kind;
        invariant(
          worldHasIntentHistory(state, world.history, "EffectOutcome", intent.id),
          `Intent ${intent.id} has outcome without EffectOutcome history`,
        );
        const evidence = state.evidence.find(
          (entry) => entry.id === evidenceId,
        );
        invariant(
          evidence?.kind === "EffectOutcome" &&
            evidence.claimId === outcomeClaimId &&
            evidence.outcome === outcomeKind,
          `Intent ${intent.id} outcome evidence is missing or inconsistent`,
        );
      }
    }
  }
}
