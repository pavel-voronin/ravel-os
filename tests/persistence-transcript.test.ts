import assert from "node:assert/strict";
import test from "node:test";
import type { KernelRun } from "../demo/kernel.ts";
import {
  EXPECTED_M6_FIRST_BOOT,
  EXPECTED_M6_SECOND_BOOT,
  EXPECTED_M6_THIRD_BOOT,
  assertPersistentRun,
} from "../demo/persistence.ts";

function result(stdout: string): KernelRun {
  return {
    status: 0,
    signal: null,
    stdout,
    stderr: "",
  };
}

test("all three complete M6 reboot transcripts are accepted", () => {
  assert.doesNotThrow(() =>
    assertPersistentRun(result(EXPECTED_M6_FIRST_BOOT), EXPECTED_M6_FIRST_BOOT),
  );
  assert.doesNotThrow(() =>
    assertPersistentRun(
      result(EXPECTED_M6_SECOND_BOOT),
      EXPECTED_M6_SECOND_BOOT,
    ),
  );
  assert.doesNotThrow(() =>
    assertPersistentRun(result(EXPECTED_M6_THIRD_BOOT), EXPECTED_M6_THIRD_BOOT),
  );
});

test("boot 2 without recovery evidence is rejected", () => {
  const missingRecovery = EXPECTED_M6_SECOND_BOOT.replace(
    "[recovery] generation 1 restored state 42 and branch A's frontier claim\n",
    "",
  );
  assert.throws(
    () =>
      assertPersistentRun(
        result(missingRecovery),
        EXPECTED_M6_SECOND_BOOT,
      ),
    /complete M6 contract/,
  );
});

test("an adapter call before durable DispatchStarted is rejected", () => {
  const wrongOrder = EXPECTED_M6_SECOND_BOOT.replace(
    [
      "[dispatch] generation 2 flushed before the simulated adapter call",
      "[adapter] simulated external result was ambiguous, not guessed",
    ].join("\n"),
    [
      "[adapter] simulated external result was ambiguous, not guessed",
      "[dispatch] generation 2 flushed before the simulated adapter call",
    ].join("\n"),
  );
  assert.throws(
    () => assertPersistentRun(result(wrongOrder), EXPECTED_M6_SECOND_BOOT),
    /complete M6 contract/,
  );
});

test("hidden automatic retry evidence is rejected", () => {
  const retried = EXPECTED_M6_SECOND_BOOT.replace(
    "[ambiguity] generation 3 forbids automatic retry after uncertainty\n",
    "[ambiguity] generation 3 forbids automatic retry after uncertainty\n[adapter] retry 2\n",
  );
  assert.throws(
    () => assertPersistentRun(result(retried), EXPECTED_M6_SECOND_BOOT),
    /complete M6 contract/,
  );
});
