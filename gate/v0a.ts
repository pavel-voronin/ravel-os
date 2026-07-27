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

function run(name: string, command: string, args: readonly string[]): CommandResult {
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

function requiredNumber(output: string, label: string): number {
  const match = output.match(new RegExp(`${label}: (\\d+)`));
  if (!match?.[1]) throw new Error(`Missing metric: ${label}`);
  return Number(match[1]);
}

function requiredPair(
  output: string,
  label: string,
  pattern: RegExp,
): readonly [number, number] {
  const match = output.match(pattern);
  if (!match?.[1] || !match[2]) throw new Error(`Missing metric pair: ${label}`);
  return [Number(match[1]), Number(match[2])];
}

function outputFor(results: readonly CommandResult[], name: string): string {
  const result = results.find((candidate) => candidate.name === name);
  if (!result) throw new Error(`Missing command result: ${name}`);
  return result.stdout;
}

const commit = git("rev-parse", "HEAD");
const baselineCommit = git("rev-list", "-n", "1", "v0a-baseline");
const initialStatus = git("status", "--porcelain");
const cleanAtStart = initialStatus.length === 0;
const allowDirty = process.env.V0A_ALLOW_DIRTY === "1";

const commands = [
  ["npm-ci", "npm", ["ci"]],
  ["demo", "npm", ["run", "demo:v0a", "--silent"]],
  ["determinism", "npm", ["run", "determinism:v0a"]],
  ["verify", "npm", ["run", "verify"]],
  ["conformance", "npm", ["run", "conformance:v0a"]],
  ["exploration", "npm", ["run", "explore:v0a"]],
  ["mutations", "npm", ["run", "mutation:v0a"]],
  ["refinement", "npm", ["run", "refinement:v0a"]],
] as const;

const results = commands.map(([name, command, args]) =>
  run(name, command, args),
);

const explorationOutput = outputFor(results, "exploration");
const determinismOutput = outputFor(results, "determinism");
const mutationOutput = outputFor(results, "mutations");
const refinementOutput = outputFor(results, "refinement");
const overlap = JSON.parse(
  readFileSync("conformance/v0a-overlap.json", "utf8"),
) as {
  readonly coverage: {
    readonly comparedTransitions: readonly string[];
    readonly comparedDerivations: readonly string[];
    readonly typescriptOnlyTransitions: readonly string[];
  };
};

const mutantMatches = [
  ...mutationOutput.matchAll(/^KILLED ([^ ]+) \(I(\d+)\)$/gm),
];
const refinementMatches = [
  ...refinementOutput.matchAll(
    /^([^:\n]+): (\d+) crash prefixes, exact before\/after only$/gm,
  ),
];
const reservationSubspace = requiredPair(
  explorationOutput,
  "Reservation subspace",
  /Reservation subspace: (\d+) transitions, (\d+) child dispatch ownership rejection/,
);
const dispatchSubspace = requiredPair(
  explorationOutput,
  "Dispatch subspace",
  /Dispatch subspace: (\d+) transitions, (\d+) child outcome ownership rejections/,
);
const jsonDomainSubspace = requiredPair(
  explorationOutput,
  "JSON-domain subspace",
  /JSON-domain subspace: (\d+) transitions, (\d+) invalid-value rejections/,
);
const fuelPolicySubspace = requiredPair(
  explorationOutput,
  "Fuel-policy subspace",
  /Fuel-policy subspace: (\d+) transitions, (\d+) caller-override rejection/,
);
const prototypeSubspace = requiredPair(
  explorationOutput,
  "Prototype subspace",
  /Prototype subspace: (\d+) evaluations, (\d+) prototype-stable result pairs/,
);

const commandPass = results.every((result) => result.exitCode === 0);
const refinementEvidenceComplete = [
  "Torn head: rejected",
  "Corrupt root: rejected",
  "Malformed head: ignored",
  "Schema-invalid root: ignored",
  "Invariant-invalid root: ignored",
  "Invariant-invalid publication: rejected",
  "Generation exhaustion: rejected before plan",
].every((line) => refinementOutput.includes(line));
const parsersComplete =
  mutantMatches.length === 20 &&
  refinementMatches.length === 4 &&
  refinementEvidenceComplete;
const status =
  commandPass && parsersComplete && (cleanAtStart || allowDirty)
    ? "PASS"
    : "FAIL";

const gateResult = {
  schemaVersion: 4,
  gate: "V0A-HARDENED",
  status: `SELF-GATE ${status}`,
  independentAudit: false,
  commit,
  baseline: {
    tag: "v0a-baseline",
    commit: baselineCommit,
  },
  cleanAtStart,
  dirtyOverrideUsed: !cleanAtStart && allowDirty,
  tools: {
    node: process.version,
    npm: spawnSync("npm", ["--version"], { encoding: "utf8" }).stdout.trim(),
    rustc: spawnSync("rustc", ["--version"], { encoding: "utf8" }).stdout.trim(),
  },
  commands: results,
  determinism: {
    processRuns: requiredNumber(determinismOutput, "Processes per artifact"),
    semanticIds: requiredNumber(determinismOutput, "Semantic IDs compared"),
    stateHashes: requiredNumber(determinismOutput, "State hashes compared"),
    traceSteps: requiredNumber(determinismOutput, "Trace steps compared"),
  },
  exploration: {
    configuration: "2 worlds, 1 domain, 1 shared intent, 3 outcomes",
    maximumDepth: requiredNumber(explorationOutput, "Maximum depth"),
    reachableStates: requiredNumber(explorationOutput, "Reachable states"),
    exploredTransitions: requiredNumber(
      explorationOutput,
      "Explored transitions",
    ),
    rejectedTransitions: requiredNumber(
      explorationOutput,
      "Rejected transitions",
    ),
    deduplicatedStates: requiredNumber(
      explorationOutput,
      "Deduplicated states",
    ),
    invariantViolations: requiredNumber(
      explorationOutput,
      "Invariant violations",
    ),
    adversarialSubspaces: {
      forkAfterReservation: {
        maximumDepth: 2,
        exploredTransitions: reservationSubspace[0],
        ownershipRejections: reservationSubspace[1],
      },
      forkAfterDispatch: {
        maximumDepth: 2,
        exploredTransitions: dispatchSubspace[0],
        ownershipRejections: dispatchSubspace[1],
      },
      invalidJsonIngress: {
        maximumDepth: 1,
        exploredTransitions: jsonDomainSubspace[0],
        invalidValueRejections: jsonDomainSubspace[1],
      },
      fuelPolicy: {
        maximumDepth: 1,
        exploredTransitions: fuelPolicySubspace[0],
        callerOverrideRejections: fuelPolicySubspace[1],
      },
      prototypeSemantics: {
        evaluations: prototypeSubspace[0],
        stableResultPairs: prototypeSubspace[1],
        globalProofClaimed: false,
      },
    },
    globalProofClaimed: false,
  },
  mutations: mutantMatches.map((match) => ({
    id: match[1],
    invariant: Number(match[2]),
    result: "KILLED",
  })),
  refinement: {
    transitions: refinementMatches.map((match) => ({
      transition: match[1],
      crashPrefixes: Number(match[2]),
      allowed: "exact before or exact after",
    })),
    tornHeadRejected: refinementOutput.includes("Torn head: rejected"),
    corruptRootRejected: refinementOutput.includes("Corrupt root: rejected"),
    malformedHeadIgnored: refinementOutput.includes("Malformed head: ignored"),
    schemaInvalidRootIgnored: refinementOutput.includes(
      "Schema-invalid root: ignored",
    ),
    invariantInvalidRootIgnored: refinementOutput.includes(
      "Invariant-invalid root: ignored",
    ),
    invariantInvalidPublicationRejected: refinementOutput.includes(
      "Invariant-invalid publication: rejected",
    ),
    generationExhaustionRejectedBeforePlan: refinementOutput.includes(
      "Generation exhaustion: rejected before plan",
    ),
  },
  oracle: overlap.coverage,
  limitations: [
    "The actor evaluator is trusted TypeScript, not a capability-enforcing sandbox.",
    "Bounded exploration covers one main finite configuration plus four declared focused subspaces.",
    "The Rust oracle covers semantic IDs, fork isolation, frontier claims, and post-claim dispatch authorization only.",
    "Storage publication uses an abstract whole-system root and atomic head slot.",
    "No real external adapter, WebAssembly actor, or hardware kernel participates in V0A.",
  ],
};

mkdirSync("gate-results", { recursive: true });
writeFileSync(
  "gate-results/V0A_HARDENED.json",
  `${JSON.stringify(gateResult, null, 2)}\n`,
);

console.log(`\nV0A-HARDENED ${status}`);
console.log(`Tested commit: ${commit}`);
console.log("Independent audit: NOT PERFORMED");
console.log("Result: gate-results/V0A_HARDENED.json");
if (!cleanAtStart) {
  console.log(
    `Initial worktree: DIRTY${allowDirty ? " (development override)" : ""}`,
  );
}

if (status !== "PASS") process.exitCode = 1;
