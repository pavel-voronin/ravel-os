import assert from "node:assert/strict";
import test from "node:test";
import type { Command } from "../model/commands.ts";
import { explore } from "../model/explorer.ts";
import { assertSystemInvariants } from "../model/invariants.ts";
import { forkedWorldsWithPendingIntent } from "./helpers.ts";

test("bounded exploration finds both claim winners and rejects the stale branch", () => {
  const initial = forkedWorldsWithPendingIntent();
  const intentId = Object.keys(initial.worlds.A?.intents ?? {})[0];
  assert.ok(intentId);

  const commands: readonly Command[] = [
    {
      kind: "claim_effect",
      worldId: "A",
      intentId,
      expectedFrontier: 0,
    },
    {
      kind: "claim_effect",
      worldId: "B",
      intentId,
      expectedFrontier: 0,
    },
  ];
  const result = explore(initial, () => commands, 2);

  for (const visited of result.visited) {
    assertSystemInvariants(visited.state);
    assert.ok(Object.keys(visited.state.claims).length <= 1);
  }
  const conflicts = result.rejections.filter(
    ({ rejection }) => rejection.reason === "FrontierConflict",
  );
  assert.equal(conflicts.length, 2);
  assert.equal(
    result.visited.filter((entry) => entry.trace.length === 1).length,
    2,
  );
});
