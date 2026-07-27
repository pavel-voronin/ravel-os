import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { pathToFileURL } from "node:url";

export const KERNEL_TARGET = "riscv64gc-unknown-none-elf";
export const KERNEL_ARTIFACT =
  "target/riscv64gc-unknown-none-elf/release/world-kernel";

export const EXPECTED_M5_RUNTIME_TRANSCRIPT = [
  "Reversible World Machine — M5 world runtime on capability IPC",
  "===============================================================",
  "[boot] QEMU virt hart 0 entered machine mode",
  "[trap] machine trap vector installed",
  "[memory] deterministic 4 KiB physical frame allocator ready",
  "[paging] two private Sv39 address spaces created",
  "[user] task A entered U-mode and wrote private value 1",
  "[isolation] task B kernel read denied by a load page fault",
  "[isolation] task B kernel write denied by a store page fault",
  "[user] task B resumed and wrote private value 2",
  "[isolation] same user VA maps distinct physical frames: PASS",
  "[objects] frame/address-space/task/endpoint/IRQ kinds registered",
  "[capability] attenuation and transfer cannot amplify rights: PASS",
  "[capability] deleted handles cannot regain meaning after slot reuse: PASS",
  "[scheduler] receiver blocked at endpoint rendezvous",
  "[ipc] endpoint capability authorized sender message 42",
  "[ipc] receiver resumed in U-mode and accepted message 42",
  "[capability] copied raw handle denied in another task: PASS",
  "[scheduler] order receiver(block) -> sender -> receiver -> intruder: PASS",
  "[revocation] budget 3 changed nothing; budget 4 removed 4 descendants",
  "[mailbox] U-mode world runtime blocked awaiting one observation",
  "[mailbox] capability IPC delivered explicit observation 35",
  "[turn] atomic Rust actor turn committed state 7 + 35 = 42",
  "[supervisor] faulted turn left state byte-for-byte at 42",
  "[fork] branches A and B retained equivalent execution state 42",
  "[frontier] branch A claimed position 1; stale branch B was denied",
  "[intent] reversible intent 350 recorded; no external adapter called",
  "[explain] state 42 <- observation 35 <- parent state 7",
].join("\n");

export const EXPECTED_BOOT_TRANSCRIPT = [
  EXPECTED_M5_RUNTIME_TRANSCRIPT,
  "[shutdown] controlled QEMU finisher",
  "RWM-M5 PASS",
  "",
].join("\n");

export interface KernelRun {
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: Error;
}

function checked(
  purpose: string,
  command: string,
  args: readonly string[],
  stdio: "inherit" | "pipe",
): SpawnSyncReturns<string> {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    stdio,
    env: { ...process.env, NO_COLOR: "1" },
  });
  if (result.error) {
    throw new Error(`${purpose} could not start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${purpose} failed with exit code ${result.status ?? 1}`);
  }
  return result;
}

export function buildKernel(stdio: "inherit" | "pipe" = "pipe"): void {
  checked(
    "RISC-V kernel build",
    "cargo",
    [
      "build",
      "--locked",
      "--release",
      "-p",
      "world-kernel",
      "--target",
      KERNEL_TARGET,
    ],
    stdio,
  );
}

export function bootKernel(): KernelRun {
  const result = spawnSync(
    "qemu-system-riscv64",
    [
      "-machine",
      "virt",
      "-cpu",
      "rv64",
      "-smp",
      "1",
      "-m",
      "128M",
      "-nographic",
      "-monitor",
      "none",
      "-bios",
      "none",
      "-device",
      `loader,file=${KERNEL_ARTIFACT},cpu-num=0`,
      "-no-reboot",
    ],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 10_000,
      env: { ...process.env, NO_COLOR: "1" },
    },
  );
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
    ...(result.error === undefined ? {} : { error: result.error }),
  };
}

export function normalizeBootTranscript(transcript: string): string {
  return `${transcript.replaceAll("\r\n", "\n").trim()}\n`;
}

export function assertKernelRun(run: KernelRun): void {
  if (run.error) {
    throw new Error(`QEMU could not complete: ${run.error.message}`);
  }
  assert.equal(run.signal, null, `QEMU ended on signal ${run.signal}`);
  assert.equal(run.status, 0, `QEMU exited with status ${run.status}`);
  assert.equal(run.stderr, "", `QEMU wrote unexpected stderr: ${run.stderr}`);
  assert.equal(
    normalizeBootTranscript(run.stdout),
    EXPECTED_BOOT_TRANSCRIPT,
    "kernel transcript differs from the complete current contract",
  );
}

function main(): void {
  console.log("Building the M5 RISC-V kernel...");
  buildKernel("inherit");
  console.log("Booting one virtual machine. Its UART output follows:");
  const run = bootKernel();
  process.stdout.write(run.stdout);
  process.stderr.write(run.stderr);
  assertKernelRun(run);
  console.log(
    "\nDemo check: PASS — the Rust world runtime completed above capability IPC.",
  );
}

const invokedPath = process.argv[1];
if (
  invokedPath !== undefined &&
  import.meta.url === pathToFileURL(invokedPath).href
) {
  main();
}
