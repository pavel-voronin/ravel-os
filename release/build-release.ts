import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  openSync,
  closeSync,
  ftruncateSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join, relative } from "node:path";

interface PackageMetadata {
  readonly name: string;
  readonly version: string;
}

const root = process.cwd();
const metadata = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
) as PackageMetadata;
const releaseName = `${metadata.name}-${metadata.version}`;
const output = join(root, "dist", releaseName);
const kernelSource = join(
  root,
  "target",
  "riscv64gc-unknown-none-elf",
  "release",
  "world-kernel",
);
const wasmSource = join(
  root,
  "target",
  "wasm32-unknown-unknown",
  "release",
  "world_wasm.wasm",
);

function checked(command: string, args: string[]): string {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} failed with exit code ${result.status ?? 1}`);
  }
  return result.stdout.trim();
}

function filesBelow(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...filesBelow(path));
    } else if (entry.isFile()) {
      files.push(path);
    }
  }
  return files;
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

checked("cargo", [
  "build",
  "--locked",
  "--release",
  "-p",
  "world-kernel",
  "--target",
  "riscv64gc-unknown-none-elf",
]);
checked("cargo", [
  "build",
  "--locked",
  "--release",
  "-p",
  "world-wasm",
  "--target",
  "wasm32-unknown-unknown",
]);

rmSync(output, { recursive: true, force: true });
mkdirSync(join(output, "web"), { recursive: true });
copyFileSync(kernelSource, join(output, "world-kernel-riscv64.elf"));
copyFileSync(wasmSource, join(output, "web", "world_wasm.wasm"));
for (const file of ["index.html", "styles.css", "app.js"]) {
  copyFileSync(join(root, "demo", "web", file), join(output, "web", file));
}
for (const file of ["demo.mjs", "README.md"]) {
  copyFileSync(join(root, "release", file), join(output, file));
}

const diskPath = join(output, "rwm-world-disk.img");
const disk = openSync(diskPath, "wx");
try {
  ftruncateSync(disk, 1024 * 1024);
} finally {
  closeSync(disk);
}
chmodSync(join(output, "demo.mjs"), 0o755);

const sourceCommit = checked("git", ["rev-parse", "HEAD"]);
const sourceDirty = checked("git", [
  "status",
  "--porcelain=v1",
  "--untracked-files=all",
]) !== "";
const artifacts = filesBelow(output)
  .filter((path) => basename(path) !== "ARTIFACTS.json")
  .map((path) => ({
    path: relative(output, path),
    bytes: statSync(path).size,
    sha256: sha256(path),
  }))
  .sort((left, right) => left.path.localeCompare(right.path));

const manifest = {
  schemaVersion: 1,
  release: metadata.version,
  sourceCommit,
  sourceDirty,
  target: {
    kernel: "riscv64gc-unknown-none-elf",
    browser: "wasm32-unknown-unknown",
  },
  artifacts,
};
writeFileSync(
  join(output, "ARTIFACTS.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);

console.log(`Release directory: ${relative(root, output)}`);
console.log(`Version: ${metadata.version}`);
console.log(`Source commit: ${sourceCommit}`);
console.log(`Source tree: ${sourceDirty ? "DIRTY" : "CLEAN"}`);
console.log(`Manifest entries: ${artifacts.length}`);
console.log(`Manifest SHA-256: ${sha256(join(output, "ARTIFACTS.json"))}`);
