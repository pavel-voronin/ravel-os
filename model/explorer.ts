import { hashValue } from "./canonical-hash.ts";
import { apply, type Rejected } from "./apply.ts";
import type { Command } from "./commands.ts";
import { assertSystemInvariants } from "./invariants.ts";
import {
  appendOwnArrayValue,
  concatOwnArrays,
  ownArrayForEach,
  ownArrayLength,
  ownArrayMap,
  removeFirstOwnArrayValue,
} from "./own-array.ts";
import type { SystemState } from "./state.ts";

export interface ExploredState {
  readonly state: SystemState;
  readonly trace: readonly Command[];
}

export interface Exploration {
  readonly visited: readonly ExploredState[];
  readonly rejections: readonly {
    trace: readonly Command[];
    command: Command;
    rejection: Rejected;
  }[];
  readonly stats: {
    readonly exploredTransitions: number;
    readonly rejectedTransitions: number;
    readonly deduplicatedStates: number;
    readonly invariantViolations: number;
  };
}

export function explore(
  initial: SystemState,
  commandsFor: (state: SystemState, trace: readonly Command[]) => readonly Command[],
  maxDepth: number,
): Exploration {
  assertSystemInvariants(initial);
  const visited: ExploredState[] = [{ state: initial, trace: [] }];
  const rejections: Exploration["rejections"][number][] = [];
  const queue = ownArrayMap(visited, (entry) => entry);
  const seen = new Set([hashValue(initial)]);
  let exploredTransitions = 0;
  let deduplicatedStates = 0;

  while (ownArrayLength(queue) > 0) {
    const current = removeFirstOwnArrayValue(queue);
    if (!current) break;
    if (ownArrayLength(current.trace) >= maxDepth) continue;
    ownArrayForEach(commandsFor(current.state, current.trace), (command) => {
      exploredTransitions += 1;
      const result = apply(current.state, command);
      if (result.kind === "Rejected") {
        appendOwnArrayValue(rejections, {
          trace: current.trace,
          command,
          rejection: result,
        });
        return;
      }
      assertSystemInvariants(result.state);
      const key = hashValue(result.state);
      if (seen.has(key)) {
        deduplicatedStates += 1;
        return;
      }
      seen.add(key);
      const next: ExploredState = {
        state: result.state,
        trace: concatOwnArrays(current.trace, [command]),
      };
      appendOwnArrayValue(visited, next);
      appendOwnArrayValue(queue, next);
    });
  }

  return {
    visited,
    rejections,
    stats: {
      exploredTransitions,
      rejectedTransitions: ownArrayLength(rejections),
      deduplicatedStates,
      invariantViolations: 0,
    },
  };
}
