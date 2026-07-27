import assert from "node:assert/strict";
import test from "node:test";
import {
  EXPECTED_BOOT_TRANSCRIPT,
  assertKernelRun,
  type KernelRun,
} from "../demo/kernel.ts";

function result(overrides: Partial<KernelRun> = {}): KernelRun {
  return {
    status: 0,
    signal: null,
    stdout: EXPECTED_BOOT_TRANSCRIPT,
    stderr: "",
    ...overrides,
  };
}

test("the complete M3 boot transcript is accepted", () => {
  assert.doesNotThrow(() => assertKernelRun(result()));
});

test("a transcript missing the denied kernel write is rejected", () => {
  assert.throws(
    () =>
      assertKernelRun(
        result({
          stdout: EXPECTED_BOOT_TRANSCRIPT.replace(
            "[isolation] task B kernel write denied by a store page fault\n",
            "",
          ),
        }),
      ),
    /complete M3 contract/,
  );
});

test("a visible FAIL cannot be hidden behind a later PASS", () => {
  assert.throws(
    () =>
      assertKernelRun(
        result({
          stdout: EXPECTED_BOOT_TRANSCRIPT.replace(
            "RWM-M3 PASS\n",
            "RWM-M3 FAIL\nRWM-M3 PASS\n",
          ),
        }),
      ),
    /complete M3 contract/,
  );
});

test("a non-zero emulator exit is rejected", () => {
  assert.throws(
    () => assertKernelRun(result({ status: 1 })),
    /exited with status 1/,
  );
});
