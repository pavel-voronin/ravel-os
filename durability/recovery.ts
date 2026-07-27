import {
  isSystemRootRecord,
  isValidHead,
  type HeadSlot,
  type StorageState,
} from "./records.ts";
import {
  assertSystemInvariants,
  InvariantViolation,
} from "../model/invariants.ts";
import { ownDataProperty } from "../model/runtime-schema.ts";
import type { SystemState } from "../model/state.ts";
import { hashValue } from "../model/canonical-hash.ts";

export function recoverHead(storage: StorageState): HeadSlot {
  const candidates = Object.values(storage.durableHeads)
    .filter(isValidHead)
    .filter((head) => {
      const record = ownDataProperty(storage.durableRecords, head.rootHash);
      if (!isSystemRootRecord(record, head.rootHash)) return false;
      try {
        assertSystemInvariants(record.state);
        return hashValue(record.state) === head.rootHash;
      } catch (error) {
        if (error instanceof InvariantViolation) return false;
        throw error;
      }
    })
    .sort((left, right) => right.generation - left.generation);
  const head = candidates[0];
  if (!head) throw new Error("No valid durable SystemHead");
  return head;
}

export function recover(storage: StorageState): SystemState {
  const head = recoverHead(storage);
  const record = ownDataProperty(storage.durableRecords, head.rootHash);
  if (!isSystemRootRecord(record, head.rootHash)) {
    throw new Error(`Missing durable root ${head.rootHash}`);
  }
  assertSystemInvariants(record.state);
  return structuredClone(record.state);
}
