import { semanticId } from "../model/canonical-hash.ts";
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

export function isValidHead(head: HeadSlot): boolean {
  return head.checksum === headChecksum(head.slot, head.generation, head.rootHash);
}
