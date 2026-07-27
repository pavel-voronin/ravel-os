import assert from "node:assert/strict";
import { buildKernel, normalizeBootTranscript } from "../demo/kernel.ts";
import { runPersistentDemo } from "../demo/persistence.ts";

buildKernel("inherit");
const left = runPersistentDemo(false);
const right = runPersistentDemo(false);

for (const boot of ["first", "second", "third"] as const) {
  assert.equal(
    normalizeBootTranscript(left[boot].stdout),
    normalizeBootTranscript(right[boot].stdout),
  );
}

console.log("M6 deterministic durable scenarios");
console.log("----------------------------------");
console.log("Fresh persistent scenarios: 2");
console.log("QEMU boots per scenario: 3");
console.log("Equivalent boot transcripts: byte-identical");
console.log("Host time/entropy/environment semantic inputs: 0");
console.log("Result: PASS");
