import assert from "node:assert/strict";
import test from "node:test";
import { runDemoScenario } from "../demo/scenario.ts";
import { assertSystemInvariants } from "../model/invariants.ts";

test("M0 demo proves fork equivalence and unique materialization", () => {
  const report = runDemoScenario();

  assert.equal(report.steps.length, 5);
  assert.equal(report.proof.equivalentBeforeMaterialization, true);
  assert.equal(report.proof.winningFrontier, 1);
  assert.equal(report.proof.staleBranchRejection, "FrontierConflict");
  assert.equal(report.proof.finalOutcome, "Succeeded");
  assert.equal(report.explanation.observationId, "request-001");
  assert.equal(report.explanation.observationSource, "demo-button");
  assert.deepEqual(report.explanation.capabilities[0]?.rights, ["SubmitIntent"]);
  assert.equal(report.explanation.claim?.position, 1);
  assert.deepEqual(report.explanation.outcome?.detail, {
    adapter: "simulated-demo-adapter",
    receipt: "demo-receipt-001",
  });
  assert.match(
    report.explanation.uncertaintyBoundary,
    /recorded evidence.*does not claim omniscient knowledge/i,
  );
});

test("M0 final state preserves all structural invariants", () => {
  const report = runDemoScenario();
  assertSystemInvariants(report.finalState);
});
