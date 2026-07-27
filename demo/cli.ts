import { ownArrayForEach } from "../model/own-array.ts";
import { runDemoScenario } from "./scenario.ts";

const report = runDemoScenario();

console.log(`\n${report.title}`);
console.log("=".repeat(report.title.length));
console.log(`\nScope: ${report.scopeNotice}\n`);

ownArrayForEach(report.steps, (step) => {
  console.log(`${step.number}. ${step.title}`);
  console.log(`   ${step.explanation}`);
  ownArrayForEach(step.facts, (fact) => {
    console.log(`   ✓ ${fact}`);
  });
  console.log();
});

console.log("What this run proved");
console.log("--------------------");
console.log(
  `✓ Equivalent branches computed the same result: ${report.proof.equivalentBeforeMaterialization ? "YES" : "NO"}`,
);
console.log(
  `✓ Exactly one frontier position was claimed: ${report.proof.winningFrontier}`,
);
console.log(
  `✓ The stale branch was rejected: ${report.proof.staleBranchRejection}`,
);
console.log(
  `✓ The winning result has recorded evidence: ${report.proof.finalOutcome}`,
);
console.log(
  "✓ The recorded receipt is evidence, not a claim that the model knows all of external reality.",
);
console.log();
