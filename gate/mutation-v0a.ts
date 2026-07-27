import { runCuratedMutations } from "../mutations/v0a.ts";

const results = runCuratedMutations();

console.log("V0A curated architecture mutations");
console.log("----------------------------------");
for (const result of results) {
  console.log(
    `${result.killed ? "KILLED" : "SURVIVED"} ${result.id} (I${result.invariant})`,
  );
  console.log(`  wrong: ${result.wrongImplementation}`);
  console.log(`  detector: ${result.killedBy}`);
  if (!result.killed) console.log(`  detail: ${result.detail}`);
}
console.log(
  `Result: ${results.filter((result) => result.killed).length}/${results.length} killed`,
);

if (results.some((result) => !result.killed)) process.exitCode = 1;
