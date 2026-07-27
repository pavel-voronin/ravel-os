import { createHash } from "node:crypto";
import type { JsonValue, SystemState, World, WorldId } from "./state.ts";

const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;

function ownRecordEntry<T>(
  record: Readonly<Record<string, T>>,
  key: string,
): T | undefined {
  const descriptor = getOwnPropertyDescriptor(record, key);
  return descriptor?.enumerable && "value" in descriptor
    ? (descriptor.value as T)
    : undefined;
}

export class InvalidJsonValue extends TypeError {
  constructor(path: string, reason: string) {
    super(`Invalid JSON value at ${path}: ${reason}`);
    this.name = "InvalidJsonValue";
  }
}

export function canonicalize(value: unknown): string {
  return encodeJson(value, "$", new Set<object>());
}

function encodeJson(
  value: unknown,
  path: string,
  ancestors: Set<object>,
): string {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new InvalidJsonValue(path, "number must be finite");
    }
    return JSON.stringify(value);
  }
  if (typeof value !== "object") {
    throw new InvalidJsonValue(path, `${typeof value} is outside the JSON domain`);
  }
  if (ancestors.has(value)) {
    throw new InvalidJsonValue(path, "cyclic references are not JSON");
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const items: string[] = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.hasOwn(value, index)) {
          throw new InvalidJsonValue(`${path}[${index}]`, "sparse array hole");
        }
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
          throw new InvalidJsonValue(
            `${path}[${index}]`,
            "array item must be an enumerable data property",
          );
        }
        items.push(encodeJson(descriptor.value, `${path}[${index}]`, ancestors));
      }
      const expectedKeys = new Set([
        ...Array.from({ length: value.length }, (_, index) => String(index)),
        "length",
      ]);
      for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== "string" || !expectedKeys.has(key)) {
          throw new InvalidJsonValue(path, "array has a non-JSON property");
        }
      }
      return `[${items.join(",")}]`;
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new InvalidJsonValue(path, "object must have a plain prototype");
    }
    const entries: [string, string][] = [];
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") {
        throw new InvalidJsonValue(path, "symbol-keyed properties are not JSON");
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
        throw new InvalidJsonValue(
          `${path}.${key}`,
          "object member must be an enumerable data property",
        );
      }
      entries.push([
        key,
        encodeJson(descriptor.value, `${path}.${key}`, ancestors),
      ]);
    }
    entries.sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    );
    return `{${entries
      .map(([key, encoded]) => `${JSON.stringify(key)}:${encoded}`)
      .join(",")}}`;
  } finally {
    ancestors.delete(value);
  }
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
  const world = ownRecordEntry(state.worlds, worldId);
  if (!world) throw new Error(`Unknown world: ${worldId}`);
  return hashValue(
    world.history.map((id) => ownRecordEntry(state.historyRecords, id)),
  );
}

export function worldHeadHash(state: SystemState, worldId: WorldId): string {
  const world = ownRecordEntry(state.worlds, worldId);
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
