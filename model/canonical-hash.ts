import { createHash } from "node:crypto";
import { isProxy } from "node:util/types";
import {
  appendOwnArrayValue,
  isArray,
  ownArrayForEach,
  ownArrayJoin,
  ownArrayLength,
  ownArrayMap,
  ownArrayValue,
  sortOwnArray,
} from "./own-array.ts";
import type { JsonValue, SystemState, World, WorldId } from "./state.ts";

const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
const defineProperty = Object.defineProperty;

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
  return snapshotAndEncodeJson(value, "$", new Set<object>()).encoded;
}

export function snapshotCanonicalJson(value: unknown): JsonValue {
  return snapshotAndEncodeJson(value, "$", new Set<object>()).snapshot;
}

export function isProxyObject(value: unknown): boolean {
  return value !== null && typeof value === "object" && isProxy(value);
}

interface SnapshotEncoding {
  readonly snapshot: JsonValue;
  readonly encoded: string;
}

function snapshotAndEncodeJson(
  value: unknown,
  path: string,
  ancestors: Set<object>,
): SnapshotEncoding {
  if (value === null) return { snapshot: null, encoded: "null" };
  if (typeof value === "string" || typeof value === "boolean") {
    return { snapshot: value, encoded: JSON.stringify(value) };
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new InvalidJsonValue(path, "number must be finite");
    }
    return { snapshot: value, encoded: JSON.stringify(value) };
  }
  if (typeof value !== "object") {
    throw new InvalidJsonValue(path, `${typeof value} is outside the JSON domain`);
  }
  if (isProxy(value)) {
    throw new InvalidJsonValue(path, "Proxy objects are outside the JSON domain");
  }
  if (ancestors.has(value)) {
    throw new InvalidJsonValue(path, "cyclic references are not JSON");
  }

  ancestors.add(value);
  try {
    if (isArray(value)) {
      const snapshot: JsonValue[] = [];
      const items: string[] = [];
      const length = ownArrayLength(value);
      for (let index = 0; index < length; index += 1) {
        const descriptor = getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
          throw new InvalidJsonValue(
            `${path}[${index}]`,
            descriptor
              ? "array item must be an enumerable data property"
              : "sparse array hole",
          );
        }
        const item = snapshotAndEncodeJson(
          descriptor.value,
          `${path}[${index}]`,
          ancestors,
        );
        appendOwnArrayValue(snapshot, item.snapshot);
        appendOwnArrayValue(items, item.encoded);
      }
      const expectedKeys = new Set<string>();
      for (let index = 0; index < length; index += 1) {
        expectedKeys.add(String(index));
      }
      expectedKeys.add("length");
      ownArrayForEach(Reflect.ownKeys(value), (key) => {
        if (typeof key !== "string" || !expectedKeys.has(key)) {
          throw new InvalidJsonValue(path, "array has a non-JSON property");
        }
      });
      return {
        snapshot,
        encoded: `[${ownArrayJoin(items, ",")}]`,
      };
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new InvalidJsonValue(path, "object must have a plain prototype");
    }
    const snapshot: Record<string, JsonValue> = {};
    const entries: [string, string][] = [];
    ownArrayForEach(Reflect.ownKeys(value), (key) => {
      if (typeof key !== "string") {
        throw new InvalidJsonValue(path, "symbol-keyed properties are not JSON");
      }
      const descriptor = getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
        throw new InvalidJsonValue(
          `${path}.${key}`,
          "object member must be an enumerable data property",
        );
      }
      const member = snapshotAndEncodeJson(
        descriptor.value,
        `${path}.${key}`,
        ancestors,
      );
      defineProperty(snapshot, key, {
        value: member.snapshot,
        enumerable: true,
        configurable: true,
        writable: true,
      });
      appendOwnArrayValue(entries, [key, member.encoded]);
    });
    sortOwnArray(entries, (leftEntry, rightEntry) => {
      const left = ownArrayValue(leftEntry, 0);
      const right = ownArrayValue(rightEntry, 0);
      return left < right ? -1 : left > right ? 1 : 0;
    });
    const encodedEntries = ownArrayMap(entries, (entry) => {
      const key = ownArrayValue(entry, 0);
      const encoded = ownArrayValue(entry, 1);
      return `${JSON.stringify(key)}:${encoded}`;
    });
    return {
      snapshot,
      encoded: `{${ownArrayJoin(encodedEntries, ",")}}`,
    };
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

function projectRecord<T, U>(
  record: Readonly<Record<string, T>>,
  project: (id: string, value: T) => U,
): Record<string, U> {
  const result: Record<string, U> = {};
  ownArrayForEach(Object.entries(record), (entry) => {
    const id = ownArrayValue(entry, 0) as string;
    const value = ownArrayValue(entry, 1) as T;
    defineProperty(result, id, {
      value: project(id, value),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  });
  return result;
}

function executionProjection(world: World): unknown {
  const actors = projectRecord(world.actors, (id, actor) => ({
    id: actor.id,
    definition: actor.definition,
    status: actor.status,
    state: {
      id: actor.state.id,
      content: actor.state.content,
      previous: actor.state.previous,
    },
    inbox: actor.inbox,
    deadLetters: ownArrayMap(actor.deadLetters, (letter) => ({
      envelopeId: letter.envelopeId,
      fault: letter.fault,
    })),
    capabilityIds: actor.capabilityIds,
  }));
  const capabilities = projectRecord(
    world.capabilities,
    (id, capability) => ({
      id: capability.id,
      holderActorId: capability.holderActorId,
      target: capability.target,
      rights: capability.rights,
      parentCapabilityId: capability.parentCapabilityId,
    }),
  );
  const envelopes = projectRecord(world.envelopes, (id, envelope) => ({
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
  }));
  const intents = projectRecord(world.intents, (id, intent) => ({
    id: intent.id,
    creatorActorId: intent.creatorActorId,
    domainId: intent.domainId,
    payload: intent.payload,
    status: intent.status,
  }));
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
    ownArrayMap(
      world.history,
      (id) => ownRecordEntry(state.historyRecords, id),
    ),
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
