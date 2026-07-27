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
import { ownArrayForEach } from "../model/own-array.ts";
import { ownDataProperty } from "../model/runtime-schema.ts";
import type { SystemState } from "../model/state.ts";
import { hashValue } from "../model/canonical-hash.ts";

export function recoverHead(storage: StorageState): HeadSlot {
  let selected: HeadSlot | null = null;
  ownArrayForEach(Object.values(storage.durableHeads), (candidate) => {
    if (!isValidHead(candidate)) return;
    const record = ownDataProperty(
      storage.durableRecords,
      candidate.rootHash,
    );
    if (!isSystemRootRecord(record, candidate.rootHash)) return;
    try {
      assertSystemInvariants(record.state);
      if (hashValue(record.state) !== candidate.rootHash) return;
    } catch (error) {
      if (error instanceof InvariantViolation) return;
      throw error;
    }
    if (selected === null || candidate.generation > selected.generation) {
      selected = candidate;
    }
  });
  if (selected === null) throw new Error("No valid durable SystemHead");
  return selected;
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
