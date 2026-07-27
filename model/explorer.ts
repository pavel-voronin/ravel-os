import { hashValue } from "./canonical-hash.ts";
import { apply, type Rejected } from "./apply.ts";
import type { Command } from "./commands.ts";
import { assertSystemInvariants } from "./invariants.ts";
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
  const queue: ExploredState[] = [...visited];
  const seen = new Set([hashValue(initial)]);
  let exploredTransitions = 0;
  let deduplicatedStates = 0;

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    if (current.trace.length >= maxDepth) continue;
    for (const command of commandsFor(current.state, current.trace)) {
      exploredTransitions += 1;
      const result = apply(current.state, command);
      if (result.kind === "Rejected") {
        rejections.push({
          trace: current.trace,
          command,
          rejection: result,
        });
        continue;
      }
      assertSystemInvariants(result.state);
      const key = hashValue(result.state);
      if (seen.has(key)) {
        deduplicatedStates += 1;
        continue;
      }
      seen.add(key);
      const next: ExploredState = {
        state: result.state,
        trace: [...current.trace, command],
      };
      visited.push(next);
      queue.push(next);
    }
  }

  return {
    visited,
    rejections,
    stats: {
      exploredTransitions,
      rejectedTransitions: rejections.length,
      deduplicatedStates,
      invariantViolations: 0,
    },
  };
}
