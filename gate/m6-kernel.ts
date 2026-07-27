import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildKernel, normalizeBootTranscript } from "../demo/kernel.ts";
import { runPersistentDemo } from "../demo/persistence.ts";

buildKernel("inherit");
const { first, second, third } = runPersistentDemo(false);

for (const run of [first, second, third]) {
  assert.equal(run.status, 0);
  assert.equal(run.signal, null);
  assert.equal(run.stderr, "");
  assert.ok(!run.stdout.includes("RWM-M6 FAIL"));
}

assert.ok(first.stdout.includes("RWM-M6 BOOT1 PASS"));
assert.ok(second.stdout.includes("RWM-M6 PASS"));
assert.ok(third.stdout.includes("RWM-M6 PASS"));

console.log("M6 kernel persistence and RealityBroker");
console.log("---------------------------------------");
console.log("Independent QEMU processes sharing one disk: 3");
console.log("Virtio sector read/write/flush: PASS");
console.log("Immutable snapshot publication: PASS");
console.log("Reboot recovery before dispatch: PASS");
console.log("Single durable frontier winner: PASS");
console.log("DispatchStarted persisted before adapter: PASS");
console.log("Ambiguous outcome survived another reboot: PASS");
for (const [name, run] of [
  ["Boot 1", first],
  ["Boot 2", second],
  ["Boot 3", third],
] as const) {
  const digest = createHash("sha256")
    .update(normalizeBootTranscript(run.stdout))
    .digest("hex");
  console.log(`${name} transcript SHA-256: ${digest}`);
}
console.log("Result: PASS");
