import type { Command } from "../model/commands.ts";
import { explore } from "../model/explorer.ts";
import { forkedWorldsWithPendingIntent, intentIdIn } from "../fixtures/v0a.ts";
import type { SystemState } from "../model/state.ts";

const maximumDepth = 4;
const initial = forkedWorldsWithPendingIntent();
const intentId = intentIdIn(initial, "A");

function commandsFor(state: SystemState): readonly Command[] {
  const commands: Command[] = [];
  for (const worldId of ["A", "B"] as const) {
    const world = state.worlds[worldId];
    const intent = world?.intents[intentId];
    if (!world || !intent) continue;
    switch (intent.status.kind) {
      case "Pending":
        commands.push({
          kind: "claim_effect",
          worldId,
          intentId,
          expectedFrontier: world.externalCursor,
        });
        break;
      case "Reserved":
        commands.push({
          kind: "mark_dispatch_started",
          worldId,
          intentId,
        });
        break;
      case "DispatchStarted":
        for (const outcome of [
          "Succeeded",
          "KnownFailure",
          "Ambiguous",
        ] as const) {
          commands.push({
            kind: "record_effect_outcome",
            worldId,
            intentId,
            outcome,
            detail: { explorer: outcome },
          });
        }
        break;
      default:
        break;
    }
  }
  return commands;
}

const result = explore(initial, (state) => commandsFor(state), maximumDepth);

console.log("V0A bounded exploration");
console.log("------------------------");
console.log("Configuration: 2 worlds, 1 domain, 1 shared intent, 3 outcomes");
console.log(`Maximum depth: ${maximumDepth}`);
console.log(`Reachable states: ${result.visited.length}`);
console.log(`Explored transitions: ${result.stats.exploredTransitions}`);
console.log(`Rejected transitions: ${result.stats.rejectedTransitions}`);
console.log(`Deduplicated states: ${result.stats.deduplicatedStates}`);
console.log(`Invariant violations: ${result.stats.invariantViolations}`);
console.log(
  `Scope: all states of this finite configuration through depth ${maximumDepth}; no global proof is claimed.`,
);

if (result.stats.invariantViolations !== 0) process.exitCode = 1;
