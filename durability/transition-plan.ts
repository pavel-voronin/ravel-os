import { hashValue } from "../model/canonical-hash.ts";
import { assertSystemInvariants } from "../model/invariants.ts";
import type { SystemState } from "../model/state.ts";
import { recoverHead } from "./recovery.ts";
import {
  headChecksum,
  isValidHead,
  type HeadSlot,
  type HeadSlotName,
  type StorageState,
  type SystemRootRecord,
} from "./records.ts";

export type StorageStep =
  | { readonly kind: "BufferRoot"; readonly record: SystemRootRecord }
  | { readonly kind: "FlushRoot"; readonly rootHash: string }
  | { readonly kind: "BufferHead"; readonly head: HeadSlot }
  | { readonly kind: "FlushHead"; readonly slot: HeadSlotName };

export interface TransitionPlan {
  readonly before: SystemState;
  readonly after: SystemState;
  readonly beforeRootHash: string;
  readonly afterRootHash: string;
  readonly steps: readonly StorageStep[];
}

export function initializeStorage(state: SystemState): StorageState {
  assertSystemInvariants(state);
  const rootHash = hashValue(state);
  const record: SystemRootRecord = { hash: rootHash, state: structuredClone(state) };
  const head: HeadSlot = {
    slot: "A",
    generation: 0,
    rootHash,
    checksum: headChecksum("A", 0, rootHash),
  };
  return {
    durableRecords: { [rootHash]: record },
    bufferedRecords: {},
    durableHeads: { A: head, B: null },
    bufferedHeads: { A: null, B: null },
  };
}

export function buildTransitionPlan(
  storage: StorageState,
  before: SystemState,
  after: SystemState,
): TransitionPlan {
  assertSystemInvariants(before);
  assertSystemInvariants(after);
  const current = recoverHead(storage);
  const beforeRootHash = hashValue(before);
  if (beforeRootHash !== current.rootHash) {
    throw new Error(
      `Transition before-state ${beforeRootHash} does not match durable head ${current.rootHash}`,
    );
  }
  if (current.generation === Number.MAX_SAFE_INTEGER) {
    throw new RangeError("SystemHead generation exhausted");
  }
  const nextGeneration = current.generation + 1;
  const slot: HeadSlotName = current.slot === "A" ? "B" : "A";
  const afterRootHash = hashValue(after);
  const record: SystemRootRecord = {
    hash: afterRootHash,
    state: structuredClone(after),
  };
  const nextHead: HeadSlot = {
    slot,
    generation: nextGeneration,
    rootHash: afterRootHash,
    checksum: headChecksum(slot, nextGeneration, afterRootHash),
  };
  if (!isValidHead(nextHead)) {
    throw new Error("Transition plan constructed an invalid SystemHead");
  }
  return {
    before,
    after,
    beforeRootHash,
    afterRootHash,
    steps: [
      { kind: "BufferRoot", record },
      { kind: "FlushRoot", rootHash: afterRootHash },
      { kind: "BufferHead", head: nextHead },
      { kind: "FlushHead", slot },
    ],
  };
}
