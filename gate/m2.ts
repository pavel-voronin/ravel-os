import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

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
const initialSourceStatus = git("status", "--porcelain");
const cleanAtStart = initialSourceStatus.length === 0;
const allowDirty = process.env.M2_ALLOW_DIRTY === "1";
const commands = [
  ["npm-ci", "npm", ["ci"]],
  ["verify", "npm", ["run", "verify"]],
  ["determinism", "npm", ["run", "determinism:m2"]],
  ["wasm", "npm", ["run", "gate:m2:wasm"]],
  ["demo", "npm", ["run", "demo:sandbox", "--silent"]],
] as const;
const results = commands.map(([name, command, args]) =>
  run(name, command, args),
);

const commandPass = results.every((result) => result.exitCode === 0);
const sourceRemainedUnchanged =
  git("status", "--porcelain") === initialSourceStatus;
const determinismPass =
  results
    .find((result) => result.name === "determinism")
    ?.stdout.includes("Host transcript: byte-identical") ?? false;
const wasmPass = [
  "Ambient imports: 0",
  "Nested interpreter: PASS",
  "Uploaded actor executions: 1",
].every(
  (line) =>
    results.find((result) => result.name === "wasm")?.stdout.includes(line) ??
    false,
);
const demoPass = [
  "Same complete receipt: YES",
  "Without capability: CapabilityDenied",
  "Import rejected before actor turn",
  "Result: OutOfFuel",
].every(
  (line) =>
    results.find((result) => result.name === "demo")?.stdout.includes(line) ??
    false,
);
const status =
  commandPass &&
  determinismPass &&
  wasmPass &&
  demoPass &&
  sourceRemainedUnchanged &&
  (cleanAtStart || allowDirty)
    ? "PASS"
    : "FAIL";

const gateResult = {
  schemaVersion: 1,
  gate: "M2-SANDBOXED-WASM-ACTORS",
  status: `SELF-GATE ${status}`,
  independentAudit: false,
  commit,
  cleanAtStart,
  sourceRemainedUnchanged,
  dirtyOverrideUsed: !cleanAtStart && allowDirty,
  tools: {
    node: process.version,
    npm: spawnSync("npm", ["--version"], { encoding: "utf8" }).stdout.trim(),
    rustc: spawnSync("rustc", ["--version"], { encoding: "utf8" }).stdout.trim(),
  },
  commands: results,
  claims: {
    serializedTurnContextAndResult: commandPass,
    noAmbientGuestImports: wasmPass,
    fixedFuelStopsEndlessActor: demoPass,
    explicitCapabilityControlsEffectResult: demoPass,
    equivalentReplayIsByteIdentical: determinismPass,
    browserAcceptsUserModuleBytes: wasmPass,
    globalProofClaimed: false,
  },
  limitations: [
    "The M2 scalar actor ABI is a bounded portable subset, not the final rich world-runtime ABI.",
    "The sandbox validates actor results but is not yet wired into the bootable kernel userland.",
    "The outer browser module and host demo reuse the same world-sandbox implementation; this is replay evidence, not independent implementation agreement.",
    "No real external adapter, persistence implementation, or hardware isolation participates in M2.",
    "The release WebAssembly artifact is size-bounded by the M2 gate but is not yet reproducibly optimized across toolchain versions.",
  ],
};

mkdirSync("gate-results", { recursive: true });
writeFileSync(
  "gate-results/M2_SANDBOXED_WASM_ACTORS.json",
  `${JSON.stringify(gateResult, null, 2)}\n`,
);

console.log(`\nM2-SANDBOXED-WASM-ACTORS ${status}`);
console.log(`Tested commit: ${commit}`);
console.log("Independent audit: NOT PERFORMED");
console.log("Result: gate-results/M2_SANDBOXED_WASM_ACTORS.json");
if (!cleanAtStart) {
  console.log(
    `Initial worktree: DIRTY${allowDirty ? " (development override)" : ""}`,
  );
}
if (!sourceRemainedUnchanged) {
  console.log("Source after commands: CHANGED");
}
if (status !== "PASS") process.exitCode = 1;
