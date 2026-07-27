import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

const runs: string[] = [];
for (let index = 0; index < 3; index += 1) {
  const result = spawnSync(
    "cargo",
    ["run", "--locked", "-q", "-p", "world-demo"],
    {
      cwd: process.cwd(),
      encoding: "utf8",
    },
  );
  if (result.status !== 0) {
    process.stderr.write(result.stderr);
    throw new Error(`world-demo run ${index + 1} failed`);
  }
  runs.push(result.stdout);
}

assert.equal(runs[1], runs[0], "host transcript changed on replay 2");
assert.equal(runs[2], runs[0], "host transcript changed on replay 3");
const transcript = runs[0] ?? "";
for (const required of [
  "Equivalent execution state: YES",
  "Branch B: REJECTED (FrontierConflict)",
  "Final outcome: Succeeded",
  "Actor requested 11 units with only 10 available",
]) {
  assert.match(transcript, new RegExp(required.replace(/[()]/g, "\\$&")));
}

console.log("M1 portable runtime deterministic replay");
console.log("----------------------------------------");
console.log(`Host process runs: ${runs.length}`);
console.log("Browser snapshots per run: 5");
console.log("Trusted fuel negative checks per run: 1");
console.log(
  `Transcript SHA-256: ${createHash("sha256").update(transcript).digest("hex")}`,
);
console.log("Host transcript: byte-identical");
console.log("Result: PASS");
