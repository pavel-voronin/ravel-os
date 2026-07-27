import type { ClaimId, IntentStatus, SystemState } from "./state.ts";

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

export function assertSystemInvariants(state: SystemState): void {
  const evidenceIds = new Set<string>();
  for (const evidence of state.evidence) {
    invariant(!evidenceIds.has(evidence.id), `Duplicate evidence ${evidence.id}`);
    evidenceIds.add(evidence.id);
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

    const domain = state.externalDomains[claim.domainId];
    invariant(domain, `Claim ${claim.id} references missing domain`);
    invariant(
      domain.currentFrontier >= claim.position,
      `Claim ${claim.id} is beyond its domain frontier`,
    );
    const world = state.worlds[claim.worldId];
    invariant(world, `Claim ${claim.id} references missing world`);
    const intent = world.intents[claim.intentId];
    invariant(intent, `Claim ${claim.id} references missing intent`);
    invariant(
      claimIdOf(intent.status) === claim.id,
      `Claim ${claim.id} is not installed on its intent`,
    );
    invariant(
      state.historyRecords[claim.createdBy],
      `Claim ${claim.id} has no creator history`,
    );
  }
  for (const domain of Object.values(state.externalDomains)) {
    invariant(
      domain.currentFrontier === (maximumClaimByDomain.get(domain.id) ?? 0),
      `Domain ${domain.id} frontier has no matching claim`,
    );
  }

  for (const world of Object.values(state.worlds)) {
    const domain = state.externalDomains[world.externalDomainId];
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
        state.historyRecords[historyId],
        `World ${world.id} references missing history ${historyId}`,
      );
    }

    for (const capability of Object.values(world.capabilities)) {
      invariant(
        capability.worldDomain === world.id,
        `Capability ${capability.id} escaped authority domain`,
      );
      const holder = world.actors[capability.holderActorId];
      invariant(holder, `Capability ${capability.id} has missing holder`);
      invariant(
        holder.capabilityIds.includes(capability.id),
        `Capability ${capability.id} is absent from holder table`,
      );
      invariant(
        state.historyRecords[capability.createdBy],
        `Capability ${capability.id} has no creator history`,
      );
      if (capability.target.kind === "EffectPort") {
        invariant(
          state.externalDomains[capability.target.domainId],
          `Capability ${capability.id} targets missing effect domain`,
        );
      } else {
        invariant(
          world.actors[capability.target.actorId],
          `Capability ${capability.id} targets missing actor`,
        );
      }
    }

    for (const actor of Object.values(world.actors)) {
      invariant(
        state.historyRecords[actor.state.createdBy],
        `Actor ${actor.id} state has no creator history`,
      );
      for (const capabilityId of actor.capabilityIds) {
        invariant(
          world.capabilities[capabilityId],
          `Actor ${actor.id} references missing capability`,
        );
      }
      for (const envelopeId of actor.inbox) {
        const envelope = world.envelopes[envelopeId];
        invariant(envelope, `Actor ${actor.id} inbox references missing envelope`);
        invariant(
          envelope.targetActorId === actor.id,
          `Envelope ${envelope.id} is in the wrong inbox`,
        );
      }
      for (const deadLetter of actor.deadLetters) {
        invariant(
          world.envelopes[deadLetter.envelopeId],
          `Dead letter references missing envelope ${deadLetter.envelopeId}`,
        );
        invariant(
          state.historyRecords[deadLetter.faultHistory]?.kind === "ActorTurnFaulted",
          `Dead letter ${deadLetter.envelopeId} has no fault history`,
        );
      }
    }

    for (const envelope of Object.values(world.envelopes)) {
      invariant(
        world.actors[envelope.targetActorId],
        `Envelope ${envelope.id} targets missing actor`,
      );
      if (envelope.origin.kind === "ExternalObservation") {
        invariant(
          state.observations[envelope.origin.observationId],
          `Envelope ${envelope.id} references missing observation`,
        );
        invariant(
          state.historyRecords[envelope.origin.deliveryHistory],
          `Envelope ${envelope.id} has no delivery history`,
        );
      } else {
        const historyId =
          envelope.origin.kind === "ActorTurn"
            ? envelope.origin.turnHistory
            : envelope.origin.faultHistory;
        invariant(
          state.historyRecords[historyId],
          `Envelope ${envelope.id} has no creator history`,
        );
      }
    }

    for (const intent of Object.values(world.intents)) {
      invariant(
        state.historyRecords[intent.creatorHistory],
        `Intent ${intent.id} has no creator history`,
      );
      invariant(
        state.externalDomains[intent.domainId],
        `Intent ${intent.id} targets missing domain`,
      );
      const claimId = claimIdOf(intent.status);
      if (claimId !== null) {
        invariant(state.claims[claimId], `Intent ${intent.id} has missing claim`);
      }
    }
  }
}
