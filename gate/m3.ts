import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { KERNEL_ARTIFACT } from "../demo/kernel.ts";

const RESULT_PATH = "gate-results/M3_BOOTABLE_RISCV_NUCLEUS.json";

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
const allowDirty = process.env.M3_ALLOW_DIRTY === "1";
const commands = [
  ["npm-ci", "npm", ["ci"]],
  ["verify", "npm", ["run", "verify"]],
  ["kernel", "npm", ["run", "gate:m3:kernel"]],
  ["determinism", "npm", ["run", "determinism:m3"]],
  ["demo", "npm", ["run", "demo:kernel"]],
] as const;
const results = commands.map(([name, command, args]) =>
  run(name, command, args),
);

const output = (name: string): string =>
  results.find((result) => result.name === name)?.stdout ?? "";
const commandPass = results.every((result) => result.exitCode === 0);
const kernelPass = [
  "Boot protocol: direct ELF loader, no firmware or OpenSBI",
  "Privilege transition: machine mode -> user mode",
  "Private user address spaces: 2",
  "Expected load page faults: 1",
  "Expected store page faults: 1",
  "Controlled shutdown: PASS",
].every((line) => output("kernel").includes(line));
const determinismPass = [
  "Fresh virtual machines: 3",
  "UART transcripts: byte-identical",
  "Result: PASS",
].every((line) => output("determinism").includes(line));
const demoPass = [
  "[boot] QEMU virt hart 0 entered machine mode",
  "[isolation] task B kernel read denied by a load page fault",
  "[isolation] task B kernel write denied by a store page fault",
  "[isolation] same user VA maps distinct physical frames: PASS",
  "RWM-M3 PASS",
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
  gate: "M3-BOOTABLE-RISCV-NUCLEUS",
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
    directElfBootWithoutFirmware: kernelPass,
    uartAndMachineTrapPath: demoPass,
    deterministicPhysicalFrameAllocation: demoPass,
    twoPrivateSv39AddressSpaces: kernelPass && demoPass,
    userModeExecution: kernelPass && demoPass,
    kernelReadAndWriteDeniedByPageFaults: kernelPass && demoPass,
    deterministicBootTranscript: determinismPass,
    controlledShutdown: kernelPass && demoPass,
    globalProofClaimed: false,
  },
  limitations: [
    "M3 is a single-core machine-mode nucleus, not yet the M4 capability microkernel.",
    "The two fixed user programs run sequentially; there is no timer-driven scheduler or IPC yet.",
    "The frame allocator is monotonic, address layouts are fixed, and page frames are not reclaimed.",
    "UART and controlled shutdown use the QEMU virt memory map; physical-board portability is not claimed.",
    "The gate is bounded builder evidence on one declared toolchain and is not an independent audit or global proof.",
  ],
};

mkdirSync("gate-results", { recursive: true });
writeFileSync(RESULT_PATH, `${JSON.stringify(gateResult, null, 2)}\n`);

console.log(`\nM3-BOOTABLE-RISCV-NUCLEUS ${status}`);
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
