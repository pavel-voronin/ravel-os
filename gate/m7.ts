import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const RESULT_PATH = "gate-results/M7_DEMONSTRATION_RELEASE.json";
const RELEASE_MANIFEST =
  "dist/reversible-world-machine-0.1.0/ARTIFACTS.json";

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
const allowDirty = process.env.M7_ALLOW_DIRTY === "1";
const commands = [
  run("npm-ci", "npm", ["ci"]),
  run("verify", "npm", ["run", "verify"]),
  run("kernel", "npm", ["run", "gate:m6:kernel"]),
  run("browser", "npm", ["run", "gate:m2:wasm"]),
  run("release", "npm", ["run", "gate:m7:release"]),
];
const output = (name: string) =>
  commands.find((result) => result.name === name)?.stdout ?? "";
const kernelPass = [
  "Independent QEMU processes sharing one disk: 3",
  "Reboot recovery before dispatch: PASS",
  "Ambiguous outcome survived another reboot: PASS",
].every((line) => output("kernel").includes(line));
const browserPass = [
  "Ambient imports: 0",
  "Nested interpreter: PASS",
].every((line) => output("browser").includes(line));
const releasePass = [
  "Release version: 0.1.0",
  "Source tree in manifest: CLEAN",
  "Release builds compared: 2",
  "Artifact manifests: byte-identical",
  "Manifest entries verified: 8",
  "Packaged QEMU boots: 3",
  "Packaged browser HTTP routes: PASS",
  "Packaged browser WASM ambient imports: 0",
].every((line) => output("release").includes(line));
const sourceRemainedUnchanged = sourceStatus() === initialStatus;
const pass =
  commands.every((result) => result.exitCode === 0) &&
  kernelPass &&
  browserPass &&
  releasePass &&
  sourceRemainedUnchanged &&
  (cleanAtStart || allowDirty);
const manifestBytes = readFileSync(RELEASE_MANIFEST);
const manifest = JSON.parse(manifestBytes.toString("utf8")) as {
  release: string;
  sourceCommit: string;
  sourceDirty: boolean;
  artifacts: readonly {
    path: string;
    bytes: number;
    sha256: string;
  }[];
};
const version = (command: string, args: string[]) =>
  spawnSync(command, args, { encoding: "utf8" }).stdout.split("\n")[0] ?? "";

writeFileSync(
  RESULT_PATH,
  `${JSON.stringify(
    {
      schemaVersion: 1,
      gate: "M7-DEMONSTRATION-RELEASE",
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
      release: {
        version: manifest.release,
        sourceCommit: manifest.sourceCommit,
        sourceDirty: manifest.sourceDirty,
        manifestPath: RELEASE_MANIFEST,
        manifestBytes: manifestBytes.length,
        manifestSha256: createHash("sha256")
          .update(manifestBytes)
          .digest("hex"),
        artifacts: manifest.artifacts,
      },
      commands,
      claims: {
        pinnedRustToolchain: true,
        versionedKernelAndBrowserArtifacts: releasePass,
        reproducibleManifestAcrossTwoBuilds: releasePass,
        packagedThreeBootKernelTour: kernelPass && releasePass,
        packagedBrowserServesRealWasm: browserPass && releasePass,
        browserWasmHasNoAmbientImports: browserPass && releasePass,
        claimEvidenceMapPresent: true,
        architectureAndThreatModelPresent: true,
        globalProofClaimed: false,
      },
      limitations: [
        "Version 0.1.0 is an educational fixed-scenario demonstration, not a general-purpose operating system.",
        "The browser runs the portable Rust/WASM runtime and sandbox, not the RISC-V hardware kernel.",
        "QEMU is the only supported machine; physical boards, SMP, preemption, PCI, networking, filesystems, and a shell are outside this release.",
        "The virtual disk has 56 immutable record slots and no garbage collection or compaction.",
        "The external adapter is simulated; Ambiguous demonstrates uncertainty instead of exactly-once delivery.",
        "Artifact reproducibility is checked by byte-identical manifests across two builds on the pinned declared toolchain, not across every operating system or linker.",
        "This is bounded builder evidence. No independent final adversarial audit was performed, so it is not labeled a hardened release.",
      ],
    },
    null,
    2,
  )}\n`,
);

console.log(`\nM7-DEMONSTRATION-RELEASE ${pass ? "PASS" : "FAIL"}`);
console.log(`Tested commit: ${commit}`);
console.log("Independent audit: NOT PERFORMED");
console.log(`Result: ${RESULT_PATH}`);
if (!cleanAtStart) console.log("Initial worktree: DIRTY");
if (!sourceRemainedUnchanged) console.log("Source after commands: CHANGED");
if (!pass) process.exitCode = 1;
