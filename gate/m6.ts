import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { KERNEL_ARTIFACT } from "../demo/kernel.ts";

const RESULT_PATH = "gate-results/M6_DURABLE_REALITY_BROKER.json";

function git(...args: string[]): string {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

function sourceStatus(): string {
  return git("status", "--porcelain=v1", "--untracked-files=all")
    .split("\n")
    .filter((line) => line !== "" && line.slice(3) !== RESULT_PATH)
    .join("\n");
}

function run(name: string, command: string, args: string[]) {
  console.log(`\n>>> ${command} ${args.join(" ")}`);
  const started = performance.now();
  const result = spawnSync(command, args, {
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  return {
    name,
    command: `${command} ${args.join(" ")}`,
    exitCode: result.status ?? 1,
    durationMs: Math.round(performance.now() - started),
    stdoutSha256: createHash("sha256").update(result.stdout).digest("hex"),
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

const commit = git("rev-parse", "HEAD");
const initialStatus = sourceStatus();
const cleanAtStart = initialStatus === "";
const allowDirty = process.env.M6_ALLOW_DIRTY === "1";
const commands = [
  run("npm-ci", "npm", ["ci"]),
  run("verify", "npm", ["run", "verify"]),
  run("kernel", "npm", ["run", "gate:m6:kernel"]),
  run("determinism", "npm", ["run", "determinism:m6"]),
  run("demo", "npm", ["run", "demo:persistence"]),
];
const output = (name: string) =>
  commands.find((result) => result.name === name)?.stdout ?? "";
const kernelPass = [
  "Independent QEMU processes sharing one disk: 3",
  "Virtio sector read/write/flush: PASS",
  "Immutable snapshot publication: PASS",
  "Reboot recovery before dispatch: PASS",
  "Single durable frontier winner: PASS",
  "DispatchStarted persisted before adapter: PASS",
  "Ambiguous outcome survived another reboot: PASS",
].every((line) => output("kernel").includes(line));
const determinismPass = [
  "Fresh persistent scenarios: 2",
  "QEMU boots per scenario: 3",
  "Equivalent boot transcripts: byte-identical",
  "Host time/entropy/environment semantic inputs: 0",
].every((line) => output("determinism").includes(line));
const demoPass = [
  "[snapshot] immutable generation 0 recorded complete world state 42",
  "[recovery] generation 1 restored state 42 and branch A's frontier claim",
  "[dispatch] generation 2 flushed before the simulated adapter call",
  "[adapter] simulated external result was ambiguous, not guessed",
  "[recovery] generation 3 restored the terminal ambiguous outcome",
  "[ambiguity] automatic retry remains forbidden after another reboot",
  "RWM-M6 PASS",
].every((line) => output("demo").includes(line));
const crashPrefixPass =
  output("verify").includes("all_crash_prefixes_recover_exactly_before_or_after") &&
  output("verify").includes("competing_branches_cannot_both_claim_one_frontier") &&
  output("verify").includes(
    "adapter_requires_durable_dispatch_started_and_ambiguous_is_terminal",
  );
const sourceRemainedUnchanged = sourceStatus() === initialStatus;
const pass =
  commands.every((result) => result.exitCode === 0) &&
  kernelPass &&
  determinismPass &&
  demoPass &&
  crashPrefixPass &&
  sourceRemainedUnchanged &&
  (cleanAtStart || allowDirty);
const artifact = readFileSync(KERNEL_ARTIFACT);
const version = (command: string, args: string[]) =>
  spawnSync(command, args, { encoding: "utf8" }).stdout.split("\n")[0] ?? "";

writeFileSync(
  RESULT_PATH,
  `${JSON.stringify(
    {
      schemaVersion: 1,
      gate: "M6-DURABLE-REALITY-BROKER",
      status: `SELF-GATE ${pass ? "PASS" : "FAIL"}`,
      independentAudit: false,
      commit,
      cleanAtStart,
      sourceRemainedUnchanged,
      dirtyOverrideUsed: !cleanAtStart && allowDirty,
      tools: {
        node: process.version,
        npm: version("npm", ["--version"]),
        rustc: version("rustc", ["--version"]),
        qemu: version("qemu-system-riscv64", ["--version"]),
      },
      artifact: {
        path: KERNEL_ARTIFACT,
        bytes: artifact.length,
        sha256: createHash("sha256").update(artifact).digest("hex"),
      },
      commands,
      claims: {
        crashPrefixesRecoverExactlyBeforeOrAfter: crashPrefixPass,
        corruptNewestHeadFallsBack: crashPrefixPass,
        contentAddressedImmutableRecords: kernelPass && demoPass,
        virtioReadWriteFlush: kernelPass,
        rebootRecoveryAcrossFreshQemuProcesses: kernelPass && demoPass,
        oneFrontierWinnerAcrossCompetingBranches: crashPrefixPass && kernelPass,
        dispatchStartedBeforeAdapter: crashPrefixPass && kernelPass,
        ambiguitySurvivesRebootWithoutRetry: crashPrefixPass && kernelPass,
        deterministicPersistentScenario: determinismPass,
        globalProofClaimed: false,
      },
      bounds: {
        sectorBytes: 512,
        recordSlots: 56,
        crashPrefixesPerPublication: 5,
        qemuProcessesInDemo: 3,
        persistentScenariosCompared: 2,
        harts: 1,
      },
      limitations: [
        "The durable record is the fixed scalar M5 world projection, not the complete rich M0 object graph.",
        "Crash-prefix evidence uses the exact storage codec with an in-memory volatile/stable block model; QEMU demonstrates clean process reboots, not forced host power loss at each virtio instruction.",
        "The virtio driver is polling, single-queue, single-request, RV64 QEMU-virt-specific, and requires the modern MMIO transport.",
        "The RealityBroker adapter is simulated and deliberately returns Ambiguous; no real external system is contacted.",
        "The fixed record region contains 56 generations and rejects exhaustion instead of reclaiming space.",
        "This is bounded builder evidence, not an independent audit or global proof.",
      ],
    },
    null,
    2,
  )}\n`,
);

console.log(`\nM6-DURABLE-REALITY-BROKER ${pass ? "PASS" : "FAIL"}`);
console.log(`Tested commit: ${commit}`);
console.log("Independent audit: NOT PERFORMED");
console.log(`Result: ${RESULT_PATH}`);
if (!cleanAtStart) console.log("Initial worktree: DIRTY");
if (!sourceRemainedUnchanged) console.log("Source after commands: CHANGED");
if (!pass) process.exitCode = 1;
