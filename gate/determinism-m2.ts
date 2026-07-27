import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

const runs: string[] = [];
for (let index = 0; index < 3; index += 1) {
  const result = spawnSync(
    "cargo",
    ["run", "--locked", "-q", "-p", "world-sandbox-demo"],
    {
      cwd: process.cwd(),
      encoding: "utf8",
    },
  );
  if (result.status !== 0) {
    process.stderr.write(result.stderr);
    throw new Error(`world-sandbox-demo run ${index + 1} failed`);
  }
  runs.push(result.stdout);
}

assert.equal(runs[1], runs[0], "sandbox transcript changed on replay 2");
assert.equal(runs[2], runs[0], "sandbox transcript changed on replay 3");
const transcript = runs[0] ?? "";
for (const required of [
  "Same complete receipt: YES",
  "Without capability: CapabilityDenied",
  "Import rejected before actor turn: wasi_snapshot_preview1::clock_time_get",
  "Result: OutOfFuel",
  "Fuel consumed: 50000",
]) {
  assert.match(transcript, new RegExp(required));
}

console.log("M2 sandbox deterministic replay");
console.log("-------------------------------");
console.log(`Host process runs: ${runs.length}`);
console.log("Equivalent sandbox receipts per run: 2");
console.log("Visible negative paths per run: 3");
console.log(
  `Transcript SHA-256: ${createHash("sha256").update(transcript).digest("hex")}`,
);
console.log("Host transcript: byte-identical");
console.log("Result: PASS");
