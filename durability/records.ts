import {
  isProxyObject,
  semanticId,
} from "../model/canonical-hash.ts";
import {
  isArray,
  ownArrayEvery,
  ownArrayMap,
  ownArrayValue,
  sortOwnArray,
} from "../model/own-array.ts";
import {
  assertSystemStateShape,
  hasOwnDataProperty,
  ownDataProperty,
  SchemaViolation,
} from "../model/runtime-schema.ts";
import type { SystemState } from "../model/state.ts";

export type HeadSlotName = "A" | "B";

export interface SystemRootRecord {
  readonly hash: string;
  readonly state: SystemState;
}

export interface HeadSlot {
  readonly slot: HeadSlotName;
  readonly generation: number;
  readonly rootHash: string;
  readonly checksum: string;
}

export interface StorageState {
  durableRecords: Record<string, SystemRootRecord>;
  bufferedRecords: Record<string, SystemRootRecord>;
  durableHeads: Record<HeadSlotName, HeadSlot | null>;
  bufferedHeads: Record<HeadSlotName, HeadSlot | null>;
}

export function headChecksum(
  slot: HeadSlotName,
  generation: number,
  rootHash: string,
): string {
  return semanticId("system-head", slot, generation, rootHash);
}

function hasExactOwnKeys(value: object, expected: readonly string[]): boolean {
  const keys = Object.keys(value);
  const wanted = ownArrayMap(expected, (key) => key);
  sortOwnArray(keys, (left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  sortOwnArray(wanted, (left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  return (
    keys.length === wanted.length &&
    ownArrayEvery(
      keys,
      (key, index) => key === ownArrayValue(wanted, index),
    )
  );
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function isSemanticId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}

export function isValidHead(head: unknown): head is HeadSlot {
  if (
    head === null ||
    typeof head !== "object" ||
    isProxyObject(head) ||
    isArray(head) ||
    !hasExactOwnKeys(head, ["slot", "generation", "rootHash", "checksum"])
  ) {
    return false;
  }
  const slot = ownDataProperty(head, "slot");
  const generation = ownDataProperty(head, "generation");
  const rootHash = ownDataProperty(head, "rootHash");
  const checksum = ownDataProperty(head, "checksum");
  if (
    !hasOwnDataProperty(head, "slot") ||
    !hasOwnDataProperty(head, "generation") ||
    !hasOwnDataProperty(head, "rootHash") ||
    !hasOwnDataProperty(head, "checksum") ||
    (slot !== "A" && slot !== "B") ||
    typeof generation !== "number" ||
    !Number.isSafeInteger(generation) ||
    generation < 0 ||
    !isSha256(rootHash) ||
    !isSemanticId(checksum)
  ) {
    return false;
  }
  return checksum === headChecksum(slot, generation, rootHash);
}

export function isSystemRootRecord(
  value: unknown,
  expectedHash: string,
): value is SystemRootRecord {
  if (
    value === null ||
    typeof value !== "object" ||
    isProxyObject(value) ||
    isArray(value) ||
    !hasExactOwnKeys(value, ["hash", "state"]) ||
    !hasOwnDataProperty(value, "hash") ||
    !hasOwnDataProperty(value, "state")
  ) {
    return false;
  }
  const hash = ownDataProperty(value, "hash");
  if (!isSha256(hash) || hash !== expectedHash) return false;
  try {
    assertSystemStateShape(ownDataProperty(value, "state"));
    return true;
  } catch (error) {
    if (error instanceof SchemaViolation) return false;
    throw error;
  }
}
