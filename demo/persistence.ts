import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  ftruncateSync,
  mkdtempSync,
  openSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  EXPECTED_M5_RUNTIME_TRANSCRIPT,
  KERNEL_ARTIFACT,
  type KernelRun,
  buildKernel,
  normalizeBootTranscript,
} from "./kernel.ts";

export const EXPECTED_M6_FIRST_BOOT = [
  EXPECTED_M5_RUNTIME_TRANSCRIPT,
  "[storage] virtio block device accepted durable read/write/flush",
  "[recovery] empty disk has no published world; initialization is explicit",
  "[snapshot] immutable generation 0 recorded complete world state 42",
  "[frontier] durable branch A won position 1; stale branch B is rejected",
  "[reboot] generation 1 flushed; the next boot must recover it",
  "[shutdown] controlled QEMU finisher",
  "RWM-M6 BOOT1 PASS",
  "",
].join("\n");

export const EXPECTED_M6_SECOND_BOOT = [
  EXPECTED_M5_RUNTIME_TRANSCRIPT,
  "[storage] virtio block device accepted durable read/write/flush",
  "[recovery] generation 1 restored state 42 and branch A's frontier claim",
  "[dispatch] generation 2 flushed before the simulated adapter call",
  "[adapter] simulated external result was ambiguous, not guessed",
  "[ambiguity] generation 3 forbids automatic retry after uncertainty",
  "[shutdown] controlled QEMU finisher",
  "RWM-M6 PASS",
  "",
].join("\n");

export const EXPECTED_M6_THIRD_BOOT = [
  EXPECTED_M5_RUNTIME_TRANSCRIPT,
  "[storage] virtio block device accepted durable read/write/flush",
  "[recovery] generation 3 restored the terminal ambiguous outcome",
  "[ambiguity] automatic retry remains forbidden after another reboot",
  "[shutdown] controlled QEMU finisher",
  "RWM-M6 PASS",
  "",
].join("\n");

export function bootPersistentKernel(diskPath: string): KernelRun {
  const result = spawnSync(
    "qemu-system-riscv64",
    [
      "-machine",
      "virt",
      "-global",
      "virtio-mmio.force-legacy=false",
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
      "-drive",
      `file=${diskPath},if=none,format=raw,cache=writeback,id=rwm`,
      "-device",
      "virtio-blk-device,drive=rwm",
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

export function assertPersistentRun(
  run: KernelRun,
  expectedTranscript: string,
): void {
  if (run.error) {
    throw new Error(`QEMU could not complete: ${run.error.message}`);
  }
  assert.equal(run.signal, null, `QEMU ended on signal ${run.signal}`);
  assert.equal(run.status, 0, `QEMU exited with status ${run.status}`);
  assert.equal(run.stderr, "", `QEMU wrote unexpected stderr: ${run.stderr}`);
  assert.equal(
    normalizeBootTranscript(run.stdout),
    expectedTranscript,
    "persistent-kernel transcript differs from the complete M6 contract",
  );
}

export function runPersistentDemo(printTranscript = true): {
  readonly first: KernelRun;
  readonly second: KernelRun;
  readonly third: KernelRun;
} {
  const directory = mkdtempSync(join(tmpdir(), "rwm-m6-"));
  const diskPath = join(directory, "durable.img");
  const descriptor = openSync(diskPath, "wx");
  try {
    ftruncateSync(descriptor, 1024 * 1024);
  } finally {
    closeSync(descriptor);
  }

  try {
    const first = bootPersistentKernel(diskPath);
    if (printTranscript) {
      process.stdout.write(first.stdout);
      process.stderr.write(first.stderr);
    }
    assertPersistentRun(first, EXPECTED_M6_FIRST_BOOT);

    const second = bootPersistentKernel(diskPath);
    if (printTranscript) {
      process.stdout.write(second.stdout);
      process.stderr.write(second.stderr);
    }
    assertPersistentRun(second, EXPECTED_M6_SECOND_BOOT);

    const third = bootPersistentKernel(diskPath);
    if (printTranscript) {
      process.stdout.write(third.stdout);
      process.stderr.write(third.stderr);
    }
    assertPersistentRun(third, EXPECTED_M6_THIRD_BOOT);
    return { first, second, third };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function main(): void {
  console.log("Building the M6 RISC-V kernel...");
  buildKernel("inherit");
  console.log(
    "Boot 1 creates a snapshot; boots 2 and 3 reuse the same virtual disk:",
  );
  runPersistentDemo();
  console.log(
    "\nDemo check: PASS — a new QEMU process recovered the old world before external dispatch.",
  );
  console.log(
    "A third QEMU process recovered the ambiguous result and still could not retry it.",
  );
}

const invokedPath = process.argv[1];
if (
  invokedPath !== undefined &&
  import.meta.url === pathToFileURL(invokedPath).href
) {
  main();
}
