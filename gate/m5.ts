import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { KERNEL_ARTIFACT } from "../demo/kernel.ts";

const RESULT_PATH = "gate-results/M5_WORLD_RUNTIME.json";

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
const allowDirty = process.env.M5_ALLOW_DIRTY === "1";
const commands = [
  run("npm-ci", "npm", ["ci"]),
  run("verify", "npm", ["run", "verify"]),
  run("kernel", "npm", ["run", "gate:m5:kernel"]),
  run("determinism", "npm", ["run", "determinism:m5"]),
  run("demo", "npm", ["run", "demo:kernel"]),
];
const output = (name: string) =>
  commands.find((result) => result.name === name)?.stdout ?? "";
const kernelPass = [
  "Shared no_std runtime function: PASS",
  "State-preserving fault agreement: PASS",
  "Fork/frontier agreement: PASS",
  "World runtime executed in U-mode: PASS",
  "Observation arrived through capability IPC: PASS",
  "External adapter calls: 0",
].every((line) => output("kernel").includes(line));
const determinismPass = [
  "Fresh virtual machines: 3",
  "UART transcripts: byte-identical",
  "External adapter calls per machine: 0",
].every((line) => output("determinism").includes(line));
const demoPass = [
  "[mailbox] capability IPC delivered explicit observation 35",
  "[turn] atomic Rust actor turn committed state 7 + 35 = 42",
  "[supervisor] faulted turn left state byte-for-byte at 42",
  "[frontier] branch A claimed position 1; stale branch B was denied",
  "[intent] reversible intent 350 recorded; no external adapter called",
  "[explain] state 42 <- observation 35 <- parent state 7",
  "RWM-M5 PASS",
].every((line) => output("demo").includes(line));
const sourceRemainedUnchanged = sourceStatus() === initialStatus;
const pass =
  commands.every((result) => result.exitCode === 0) &&
  kernelPass &&
  determinismPass &&
  demoPass &&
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
      gate: "M5-WORLD-RUNTIME",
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
        sharedHostAndUserModeRuntime: kernelPass,
        observationDeliveredThroughCapabilityIpc: kernelPass && demoPass,
        actorTurnIsAtomic: kernelPass && demoPass,
        supervisedFaultIsStatePreserving: kernelPass && demoPass,
        forkAndFrontierConflictAreVisible: kernelPass && demoPass,
        causalProvenanceIsVisible: kernelPass && demoPass,
        externalAdapterCalls: 0,
        deterministicTranscript: determinismPass,
        globalProofClaimed: false,
      },
      limitations: [
        "M5 is one fixed scalar world scenario, not the complete rich M0 data model or WebAssembly actor ABI.",
        "The U-mode runtime writes one in-memory trace page; it has no persistent object store or reboot recovery.",
        "Mailbox delivery uses one synchronous endpoint and fixed cooperative task phases.",
        "The reversible intent is deliberately not dispatched to an external adapter.",
        "This is bounded builder evidence, not an independent audit or global proof.",
      ],
    },
    null,
    2,
  )}\n`,
);

console.log(`\nM5-WORLD-RUNTIME ${pass ? "PASS" : "FAIL"}`);
console.log(`Tested commit: ${commit}`);
console.log("Independent audit: NOT PERFORMED");
console.log(`Result: ${RESULT_PATH}`);
if (!cleanAtStart) console.log("Initial worktree: DIRTY");
if (!sourceRemainedUnchanged) console.log("Source after commands: CHANGED");
if (!pass) process.exitCode = 1;
