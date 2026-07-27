import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { KERNEL_ARTIFACT } from "../demo/kernel.ts";

const RESULT_PATH = "gate-results/M4_CAPABILITY_MICROKERNEL.json";

interface CommandResult {
  readonly name: string;
  readonly command: string;
  readonly exitCode: number;
  readonly durationMs: number;
  readonly stdoutSha256: string;
  readonly stdout: string;
  readonly stderr: string;
}

function git(...args: readonly string[]): string {
  const result = spawnSync("git", args, {
    cwd: process.cwd(),
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout.trim();
}

function sourceStatus(): string {
  return git("status", "--porcelain=v1", "--untracked-files=all")
    .split("\n")
    .filter((line) => line !== "" && line.slice(3) !== RESULT_PATH)
    .join("\n");
}

function run(
  name: string,
  command: string,
  args: readonly string[],
): CommandResult {
  console.log(`\n>>> ${command} ${args.join(" ")}`);
  const started = performance.now();
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  });
  const durationMs = Math.round(performance.now() - started);
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  return {
    name,
    command: `${command} ${args.join(" ")}`,
    exitCode: result.status ?? 1,
    durationMs,
    stdoutSha256: createHash("sha256").update(result.stdout).digest("hex"),
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

const commit = git("rev-parse", "HEAD");
const initialSourceStatus = sourceStatus();
const cleanAtStart = initialSourceStatus.length === 0;
const allowDirty = process.env.M4_ALLOW_DIRTY === "1";
const commands = [
  ["npm-ci", "npm", ["ci"]],
  ["verify", "npm", ["run", "verify"]],
  ["kernel", "npm", ["run", "gate:m4:kernel"]],
  ["determinism", "npm", ["run", "determinism:m4"]],
  ["demo", "npm", ["run", "demo:kernel"]],
] as const;
const results = commands.map(([name, command, args]) =>
  run(name, command, args),
);

const output = (name: string): string =>
  results.find((result) => result.name === name)?.stdout ?? "";
const commandPass = results.every((result) => result.exitCode === 0);
const kernelPass = [
  "Kernel object kinds: 5",
  "Task-local capability tables: PASS",
  "Authorized synchronous endpoint message: 42",
  "Copied-handle denial: PASS",
  "Deterministic scheduler activations: 4",
  "Attenuation/transfer non-amplification: PASS",
  "Deletion/stale-handle protection: PASS",
  "Atomic bounded revocation: PASS",
].every((line) => output("kernel").includes(line));
const determinismPass = [
  "Fresh virtual machines: 3",
  "Denied copied handles per machine: 1",
  "UART transcripts: byte-identical",
  "Result: PASS",
].every((line) => output("determinism").includes(line));
const demoPass = [
  "[isolation] task B kernel write denied by a store page fault",
  "[scheduler] receiver blocked at endpoint rendezvous",
  "[ipc] endpoint capability authorized sender message 42",
  "[ipc] receiver resumed in U-mode and accepted message 42",
  "[capability] copied raw handle denied in another task: PASS",
  "[revocation] budget 3 changed nothing; budget 4 removed 4 descendants",
  "RWM-M4 PASS",
  "Demo check: PASS",
].every((line) => output("demo").includes(line));
const sourceRemainedUnchanged = sourceStatus() === initialSourceStatus;
const status =
  commandPass &&
  kernelPass &&
  determinismPass &&
  demoPass &&
  sourceRemainedUnchanged &&
  (cleanAtStart || allowDirty)
    ? "PASS"
    : "FAIL";

const artifact = readFileSync(KERNEL_ARTIFACT);
const version = (command: string, args: readonly string[]): string =>
  spawnSync(command, args, { encoding: "utf8" }).stdout.split("\n")[0] ?? "";
const gateResult = {
  schemaVersion: 1,
  gate: "M4-CAPABILITY-MICROKERNEL",
  status: `SELF-GATE ${status}`,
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
  commands: results,
  claims: {
    m3MemoryIsolationPreserved: demoPass,
    fiveKernelObjectKindsRepresented: kernelPass,
    handlesAreTaskLocalAndGenerationChecked: kernelPass,
    attenuationAndTransferDoNotAmplify: kernelPass,
    deletionInvalidatesStaleHandles: kernelPass,
    revocationIsBoundedAndAtomic: kernelPass,
    endpointIpcRequiresSendAndReceiveAuthority: kernelPass && demoPass,
    copiedRawHandleIsDenied: kernelPass && demoPass,
    schedulingOrderAndTranscriptAreDeterministic: determinismPass && demoPass,
    globalProofClaimed: false,
  },
  limitations: [
    "M4 schedules four fixed cooperative activations; it does not yet save arbitrary user register contexts or preempt on a timer.",
    "The capability and lineage tables are fixed-size, and exhausted generations or lineage slots are not reclaimed.",
    "The hardware demo uses one synchronous endpoint; general endpoint queues, reply capabilities, and capability transfer through IPC remain future work.",
    "IRQ is represented as a typed kernel object but no physical interrupt is dispatched in this milestone.",
    "The gate is bounded builder evidence on one declared toolchain and is not an independent audit or global proof.",
  ],
};

mkdirSync("gate-results", { recursive: true });
writeFileSync(RESULT_PATH, `${JSON.stringify(gateResult, null, 2)}\n`);

console.log(`\nM4-CAPABILITY-MICROKERNEL ${status}`);
console.log(`Tested commit: ${commit}`);
console.log("Independent audit: NOT PERFORMED");
console.log(`Result: ${RESULT_PATH}`);
if (!cleanAtStart) {
  console.log(
    `Initial worktree: DIRTY${allowDirty ? " (development override)" : ""}`,
  );
}
if (!sourceRemainedUnchanged) {
  console.log("Source after commands: CHANGED");
}
if (status !== "PASS") process.exitCode = 1;
