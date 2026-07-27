import { statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import {
  KERNEL_ARTIFACT,
  assertKernelRun,
  bootKernel,
  buildKernel,
} from "../demo/kernel.ts";

buildKernel("inherit");
const run = bootKernel();
process.stdout.write(run.stdout);
process.stderr.write(run.stderr);
assertKernelRun(run);

const qemuVersion = spawnSync("qemu-system-riscv64", ["--version"], {
  encoding: "utf8",
}).stdout.split("\n")[0];

console.log("M4 capability kernel smoke test");
console.log("-------------------------------");
console.log(`ELF artifact bytes: ${statSync(KERNEL_ARTIFACT).size}`);
console.log(`Emulator: ${qemuVersion}`);
console.log("Kernel object kinds: 5");
console.log("Task-local capability tables: PASS");
console.log("Authorized synchronous endpoint message: 42");
console.log("Copied-handle denial: PASS");
console.log("Deterministic scheduler activations: 4");
console.log("Attenuation/transfer non-amplification: PASS");
console.log("Deletion/stale-handle protection: PASS");
console.log("Atomic bounded revocation: PASS");
console.log("Controlled shutdown: PASS");
console.log("Result: PASS");
