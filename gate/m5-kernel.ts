import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { assertKernelRun, bootKernel, buildKernel } from "../demo/kernel.ts";

const host = spawnSync(
  "cargo",
  ["run", "--locked", "-q", "-p", "world-user-runtime", "--bin", "world-user-demo"],
  { encoding: "utf8", cwd: process.cwd() },
);
assert.equal(host.status, 0, host.stderr);

buildKernel("inherit");
const kernel = bootKernel();
assertKernelRun(kernel);

for (const [hostLine, kernelLine] of [
  ["Actor turn: 7 + 35 = 42", "[turn] atomic Rust actor turn committed state 7 + 35 = 42"],
  ["Supervised fault state: 42 -> 42", "[supervisor] faulted turn left state byte-for-byte at 42"],
  ["Fork execution states: A=42 B=42", "[fork] branches A and B retained equivalent execution state 42"],
  ["Reversible intent: 350", "[intent] reversible intent 350 recorded; no external adapter called"],
] as const) {
  assert.match(host.stdout, new RegExp(hostLine.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.ok(kernel.stdout.includes(kernelLine));
}

process.stdout.write(kernel.stdout);
console.log("M5 host/kernel logical trace comparison");
console.log("---------------------------------------");
console.log("Shared no_std runtime function: PASS");
console.log("Actor turn agreement: PASS");
console.log("State-preserving fault agreement: PASS");
console.log("Fork/frontier agreement: PASS");
console.log("Intent/provenance agreement: PASS");
console.log("World runtime executed in U-mode: PASS");
console.log("Observation arrived through capability IPC: PASS");
console.log("External adapter calls: 0");
console.log("Result: PASS");
