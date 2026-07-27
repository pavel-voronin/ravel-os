import {
  isValidHead,
  type HeadSlot,
  type StorageState,
} from "./records.ts";
import type { SystemState } from "../model/state.ts";
import { hashValue, InvalidJsonValue } from "../model/canonical-hash.ts";

export function recoverHead(storage: StorageState): HeadSlot {
  const candidates = Object.values(storage.durableHeads)
    .filter((head): head is HeadSlot => head !== null)
    .filter((head) => {
      const record = storage.durableRecords[head.rootHash];
      if (
        !isValidHead(head) ||
        record === undefined ||
        record.hash !== head.rootHash
      ) {
        return false;
      }
      try {
        return hashValue(record.state) === head.rootHash;
      } catch (error) {
        if (error instanceof InvalidJsonValue) return false;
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
  const record = storage.durableRecords[head.rootHash];
  if (!record) throw new Error(`Missing durable root ${head.rootHash}`);
  return structuredClone(record.state);
}
