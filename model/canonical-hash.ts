import { createHash } from "node:crypto";
import type { JsonValue, SystemState, World, WorldId } from "./state.ts";

export function canonicalize(value: unknown): string {
  return JSON.stringify(normalize(value));
}

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(normalize);
  }
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(source)
        .sort()
        .map((key) => [key, normalize(source[key])]),
    );
  }
  return value;
}

export function hashValue(value: unknown): string {
  return createHash("sha256").update(canonicalize(value)).digest("hex");
}

export function semanticId(...parts: readonly JsonValue[]): string {
  return hashValue(parts).slice(0, 32);
}

function executionProjection(world: World): unknown {
  const actors = Object.fromEntries(
    Object.entries(world.actors).map(([id, actor]) => [
      id,
      {
        id: actor.id,
        definition: actor.definition,
        status: actor.status,
        state: {
          id: actor.state.id,
          content: actor.state.content,
          previous: actor.state.previous,
        },
        inbox: actor.inbox,
        deadLetters: actor.deadLetters.map((letter) => ({
          envelopeId: letter.envelopeId,
          fault: letter.fault,
        })),
        capabilityIds: actor.capabilityIds,
      },
    ]),
  );
  const capabilities = Object.fromEntries(
    Object.entries(world.capabilities).map(([id, capability]) => [
      id,
      {
        id: capability.id,
        holderActorId: capability.holderActorId,
        target: capability.target,
        rights: capability.rights,
        parentCapabilityId: capability.parentCapabilityId,
      },
    ]),
  );
  const envelopes = Object.fromEntries(
    Object.entries(world.envelopes).map(([id, envelope]) => [
      id,
      {
        id: envelope.id,
        targetActorId: envelope.targetActorId,
        payload: envelope.payload,
        origin:
          envelope.origin.kind === "ExternalObservation"
            ? {
                kind: envelope.origin.kind,
                observationId: envelope.origin.observationId,
              }
            : envelope.origin.kind === "ActorTurn"
              ? {
                  kind: envelope.origin.kind,
                  senderActorId: envelope.origin.senderActorId,
                }
              : {
                  kind: envelope.origin.kind,
                  failedEnvelopeId: envelope.origin.failedEnvelopeId,
                },
      },
    ]),
  );
  const intents = Object.fromEntries(
    Object.entries(world.intents).map(([id, intent]) => [
      id,
      {
        id: intent.id,
        creatorActorId: intent.creatorActorId,
        domainId: intent.domainId,
        payload: intent.payload,
        status: intent.status,
      },
    ]),
  );
  return {
    logicalTime: world.logicalTime,
    actors,
    envelopes,
    capabilities,
    intents,
  };
}

export function executionStateHash(world: World): string {
  return hashValue(executionProjection(world));
}

export function historyHash(state: SystemState, worldId: WorldId): string {
  const world = state.worlds[worldId];
  if (!world) throw new Error(`Unknown world: ${worldId}`);
  return hashValue(world.history.map((id) => state.historyRecords[id]));
}

export function worldHeadHash(state: SystemState, worldId: WorldId): string {
  const world = state.worlds[worldId];
  if (!world) throw new Error(`Unknown world: ${worldId}`);
  return hashValue({
    executionStateHash: executionStateHash(world),
    historyHash: historyHash(state, worldId),
    worldId: world.id,
    parentWorldId: world.parentWorldId,
    forkedAt: world.forkedAt,
    externalDomainId: world.externalDomainId,
    externalCursor: world.externalCursor,
  });
}
