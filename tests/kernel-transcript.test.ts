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

test("the complete current boot transcript is accepted", () => {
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
    /complete current contract/,
  );
});

test("a transcript missing the copied-handle denial is rejected", () => {
  assert.throws(
    () =>
      assertKernelRun(
        result({
          stdout: EXPECTED_BOOT_TRANSCRIPT.replace(
            "[capability] copied raw handle denied in another task: PASS\n",
            "",
          ),
        }),
      ),
    /complete current contract/,
  );
});

test("a transcript missing the state-preserving supervisor fault is rejected", () => {
  assert.throws(
    () =>
      assertKernelRun(
        result({
          stdout: EXPECTED_BOOT_TRANSCRIPT.replace(
            "[supervisor] faulted turn left state byte-for-byte at 42\n",
            "",
          ),
        }),
      ),
    /complete current contract/,
  );
});

test("a visible FAIL cannot be hidden behind a later PASS", () => {
  assert.throws(
    () =>
      assertKernelRun(
        result({
          stdout: EXPECTED_BOOT_TRANSCRIPT.replace(
            "RWM-M5 PASS\n",
            "RWM-M5 FAIL\nRWM-M5 PASS\n",
          ),
        }),
      ),
    /complete current contract/,
  );
});

test("a non-zero emulator exit is rejected", () => {
  assert.throws(
    () => assertKernelRun(result({ status: 1 })),
    /exited with status 1/,
  );
});
