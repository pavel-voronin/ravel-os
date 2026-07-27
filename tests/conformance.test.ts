import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { semanticId } from "../model/canonical-hash.ts";
import type { JsonValue } from "../model/state.ts";
import { runDemoScenario } from "../demo/scenario.ts";
import { apply } from "../model/apply.ts";
import {
  claimedBranchA,
  intentIdIn,
  mustApply,
} from "../fixtures/v0a.ts";

interface IdentifierFixture {
  readonly name: string;
  readonly parts: JsonValue[];
  readonly expected: string;
}

interface ConformanceFixture {
  readonly schemaVersion: number;
  readonly identifiers: IdentifierFixture[];
}

test("reference semantic IDs match the shared Rust conformance fixture", () => {
  const fixture = JSON.parse(
    readFileSync(
      new URL("../conformance/m0-identifiers.json", import.meta.url),
      "utf8",
    ),
  ) as ConformanceFixture;

  assert.equal(fixture.schemaVersion, 1);
  for (const identifier of fixture.identifiers) {
    assert.equal(
      semanticId(...identifier.parts),
      identifier.expected,
      identifier.name,
    );
  }
});

test("reference claim race matches the shared Rust conformance fixture", () => {
  const fixture = JSON.parse(
    readFileSync(
      new URL("../conformance/v0a-overlap.json", import.meta.url),
      "utf8",
    ),
  ) as {
    readonly schemaVersion: number;
    readonly claimRace: {
      readonly intentId: string;
      readonly claimId: string;
      readonly claimedPosition: number;
      readonly loserError: string;
      readonly finalFrontier: number;
      readonly finalClaimCount: number;
    };
  };
  const report = runDemoScenario();

  assert.equal(fixture.schemaVersion, 1);
  assert.equal(report.explanation.intentId, fixture.claimRace.intentId);
  assert.equal(report.explanation.claim?.id, fixture.claimRace.claimId);
  assert.equal(
    report.explanation.claim?.position,
    fixture.claimRace.claimedPosition,
  );
  assert.equal(
    report.proof.staleBranchRejection,
    fixture.claimRace.loserError,
  );
  assert.equal(report.proof.winningFrontier, fixture.claimRace.finalFrontier);
  assert.equal(
    Object.keys(report.finalState.claims).length,
    fixture.claimRace.finalClaimCount,
  );
});

test("reference fork-after-claim authorization matches the Rust fixture", () => {
  const fixture = JSON.parse(
    readFileSync(
      new URL("../conformance/v0a-overlap.json", import.meta.url),
      "utf8",
    ),
  ) as {
    readonly forkAfterClaim: {
      readonly sourceWorldId: string;
      readonly childWorldId: string;
      readonly childDispatchError: string;
      readonly ownerStatusAfterDispatch: string;
      readonly childStatusAfterRejection: string;
      readonly finalClaimCount: number;
    };
  };
  const expected = fixture.forkAfterClaim;
  let state = claimedBranchA();
  const intentId = intentIdIn(state, expected.sourceWorldId);
  state = mustApply(state, {
    kind: "fork_world",
    sourceWorldId: expected.sourceWorldId,
    childWorldId: expected.childWorldId,
  }).state;

  const childResult = apply(state, {
    kind: "mark_dispatch_started",
    worldId: expected.childWorldId,
    intentId,
  });
  assert.deepEqual(childResult, {
    kind: "Rejected",
    reason: expected.childDispatchError,
  });
  assert.equal(
    state.worlds[expected.childWorldId]?.intents[intentId]?.status.kind,
    expected.childStatusAfterRejection,
  );

  state = mustApply(state, {
    kind: "mark_dispatch_started",
    worldId: expected.sourceWorldId,
    intentId,
  }).state;
  assert.equal(
    state.worlds[expected.sourceWorldId]?.intents[intentId]?.status.kind,
    expected.ownerStatusAfterDispatch,
  );
  assert.equal(Object.keys(state.claims).length, expected.finalClaimCount);
});
