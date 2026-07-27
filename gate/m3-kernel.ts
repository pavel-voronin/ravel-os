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

console.log("M3 kernel smoke test");
console.log("--------------------");
console.log(`ELF artifact bytes: ${statSync(KERNEL_ARTIFACT).size}`);
console.log(`Emulator: ${qemuVersion}`);
console.log("Boot protocol: direct ELF loader, no firmware or OpenSBI");
console.log("Privilege transition: machine mode -> user mode");
console.log("Private user address spaces: 2");
console.log("Expected load page faults: 1");
console.log("Expected store page faults: 1");
console.log("Controlled shutdown: PASS");
console.log("Result: PASS");
