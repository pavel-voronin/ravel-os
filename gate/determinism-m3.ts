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

assert.equal(transcripts[1], transcripts[0], "boot replay 2 changed");
assert.equal(transcripts[2], transcripts[0], "boot replay 3 changed");

const transcript = transcripts[0] ?? "";
console.log("M3 deterministic QEMU boot");
console.log("--------------------------");
console.log(`Fresh virtual machines: ${transcripts.length}`);
console.log("User tasks per machine: 2");
console.log("Denied kernel accesses per machine: 2");
console.log(
  `Transcript SHA-256: ${createHash("sha256").update(transcript).digest("hex")}`,
);
console.log("UART transcripts: byte-identical");
console.log("Result: PASS");
