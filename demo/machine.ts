import {
  executionStateHash,
  worldHeadHash,
} from "../model/canonical-hash.ts";
import { ownArrayMap } from "../model/own-array.ts";
import { runDemoScenario } from "./scenario.ts";

const report = runDemoScenario();
const branchA = report.finalState.worlds["branch-a"];
const branchB = report.finalState.worlds["branch-b"];
if (!branchA || !branchB) throw new Error("M0 demo branches are missing");

const projection = {
  schemaVersion: 1,
  milestone: "V0A",
  semanticIds: {
    inputEnvelope: report.explanation.inputEnvelopeId,
    effectIntent: report.explanation.intentId,
    claim: report.explanation.claim?.id ?? null,
    turn: report.explanation.turnHistoryId,
  },
  stateHashes: {
    branchAExecution: executionStateHash(branchA),
    branchBExecution: executionStateHash(branchB),
    branchAHead: worldHeadHash(report.finalState, "branch-a"),
    branchBHead: worldHeadHash(report.finalState, "branch-b"),
  },
  proof: report.proof,
  trace: ownArrayMap(report.steps, (step) => ({
    number: step.number,
    title: step.title,
    facts: step.facts,
  })),
};

process.stdout.write(`${JSON.stringify(projection, null, 2)}\n`);
