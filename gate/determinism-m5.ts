import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  assertKernelRun,
  bootKernel,
  buildKernel,
  normalizeBootTranscript,
} from "../demo/kernel.ts";

buildKernel("inherit");
const transcripts: string[] = [];
for (let index = 0; index < 3; index += 1) {
  const run = bootKernel();
  assertKernelRun(run);
  transcripts.push(normalizeBootTranscript(run.stdout));
}
assert.equal(transcripts[1], transcripts[0]);
assert.equal(transcripts[2], transcripts[0]);

const transcript = transcripts[0] ?? "";
console.log("M5 deterministic world-runtime boot");
console.log("-----------------------------------");
console.log("Fresh virtual machines: 3");
console.log("U-mode world scenarios per machine: 1");
console.log("External adapter calls per machine: 0");
console.log(
  `Transcript SHA-256: ${createHash("sha256").update(transcript).digest("hex")}`,
);
console.log("UART transcripts: byte-identical");
console.log("Result: PASS");
