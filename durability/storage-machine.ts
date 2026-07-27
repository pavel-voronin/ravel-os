import {
  isValidHead,
  type StorageState,
} from "./records.ts";
import type { StorageStep } from "./transition-plan.ts";

export function executeStorageStep(
  input: StorageState,
  step: StorageStep,
): StorageState {
  const state = structuredClone(input);
  switch (step.kind) {
    case "BufferRoot":
      state.bufferedRecords[step.record.hash] = structuredClone(step.record);
      return state;
    case "FlushRoot": {
      const record = state.bufferedRecords[step.rootHash];
      if (!record) throw new Error(`Root ${step.rootHash} was not buffered`);
      state.durableRecords[step.rootHash] = record;
      delete state.bufferedRecords[step.rootHash];
      return state;
    }
    case "BufferHead":
      if (!isValidHead(step.head)) {
        throw new Error("Cannot buffer invalid SystemHead");
      }
      if (!state.durableRecords[step.head.rootHash]) {
        throw new Error(`Head references unflushed root ${step.head.rootHash}`);
      }
      state.bufferedHeads[step.head.slot] = structuredClone(step.head);
      return state;
    case "FlushHead": {
      const head = state.bufferedHeads[step.slot];
      if (!head) throw new Error(`Head slot ${step.slot} was not buffered`);
      state.durableHeads[step.slot] = head;
      state.bufferedHeads[step.slot] = null;
      return state;
    }
  }
}

export function crashStorage(input: StorageState): StorageState {
  const state = structuredClone(input);
  state.bufferedRecords = {};
  state.bufferedHeads = { A: null, B: null };
  return state;
}
