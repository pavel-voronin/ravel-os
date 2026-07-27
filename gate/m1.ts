import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
const cleanAtStart = git("status", "--porcelain").length === 0;
const allowDirty = process.env.M1_ALLOW_DIRTY === "1";
const fixture = JSON.parse(
  readFileSync("conformance/m1-portable.json", "utf8"),
) as {
  readonly schemaVersion: number;
  readonly coverage: {
    readonly comparedTransitions: readonly string[];
    readonly comparedDerivations: readonly string[];
    readonly outsideM1PortableScope: readonly string[];
  };
};

const commands = [
  ["npm-ci", "npm", ["ci"]],
  ["verify", "npm", ["run", "verify"]],
  ["conformance", "npm", ["run", "conformance:m1"]],
  ["determinism", "npm", ["run", "determinism:m1"]],
  ["wasm", "npm", ["run", "gate:m1:wasm"]],
  ["demo", "npm", ["run", "demo:rust", "--silent"]],
] as const;
const results = commands.map(([name, command, args]) =>
  run(name, command, args),
);
const commandPass = results.every((result) => result.exitCode === 0);
const conformancePass =
  results
    .find((result) => result.name === "conformance")
    ?.stdout.includes("Result: PASS") ?? false;
const determinismPass =
  results
    .find((result) => result.name === "determinism")
    ?.stdout.includes("Host transcript: byte-identical") ?? false;
const demoPass = [
  "Equivalent execution state: YES",
  "Branch B: REJECTED (FrontierConflict)",
  "Final outcome: Succeeded",
  "0 intents were created",
].every(
  (line) =>
    results
      .find((result) => result.name === "demo")
      ?.stdout.includes(line) ?? false,
);
const status =
  commandPass &&
  conformancePass &&
  determinismPass &&
  demoPass &&
  (cleanAtStart || allowDirty)
    ? "PASS"
    : "FAIL";

const gateResult = {
  schemaVersion: 1,
  gate: "M1-PORTABLE-RUNTIME",
  status: `SELF-GATE ${status}`,
  independentAudit: false,
  commit,
  cleanAtStart,
  dirtyOverrideUsed: !cleanAtStart && allowDirty,
  tools: {
    node: process.version,
    npm: spawnSync("npm", ["--version"], { encoding: "utf8" }).stdout.trim(),
    rustc: spawnSync("rustc", ["--version"], { encoding: "utf8" }).stdout.trim(),
  },
  fixtureSchemaVersion: fixture.schemaVersion,
  oracle: fixture.coverage,
  commands: results,
  claims: {
    hostAndBrowserExecuteSamePortableCore: commandPass,
    deterministicHostTranscript: determinismPass,
    wasmHasNoAmbientImports: commandPass,
    trustedFuelFaultIsStatePreserving: commandPass,
    completeGuidedScenarioVisible: demoPass,
    globalProofClaimed: false,
  },
  limitations: [
    "The portable actor is a built-in deterministic actor definition, not yet a user-supplied WebAssembly sandbox.",
    "Actor-to-actor send and supervisor notification remain TypeScript-only.",
    "Storage publication and recovery remain refinement-model-only.",
    "The browser receipt is simulated; no real external adapter is called.",
    "No bootable kernel or hardware isolation participates in M1.",
  ],
};

mkdirSync("gate-results", { recursive: true });
writeFileSync(
  "gate-results/M1_PORTABLE_RUNTIME.json",
  `${JSON.stringify(gateResult, null, 2)}\n`,
);

console.log(`\nM1-PORTABLE-RUNTIME ${status}`);
console.log(`Tested commit: ${commit}`);
console.log("Independent audit: NOT PERFORMED");
console.log("Result: gate-results/M1_PORTABLE_RUNTIME.json");
if (!cleanAtStart) {
  console.log(
    `Initial worktree: DIRTY${allowDirty ? " (development override)" : ""}`,
  );
}
if (status !== "PASS") process.exitCode = 1;
