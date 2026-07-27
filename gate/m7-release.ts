import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface Artifact {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

interface Manifest {
  readonly schemaVersion: number;
  readonly release: string;
  readonly sourceCommit: string;
  readonly sourceDirty: boolean;
  readonly artifacts: readonly Artifact[];
}

const releaseDirectory = "dist/reversible-world-machine-0.1.0";
const manifestPath = join(releaseDirectory, "ARTIFACTS.json");

function checked(command: string, args: string[]) {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  assert.equal(result.signal, null, `${command} ended on ${result.signal}`);
  assert.equal(result.status, 0, `${command} failed`);
  return result;
}

function hash(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function browserSmoke(packageDirectory: string): Promise<void> {
  const child = spawn(process.execPath, ["demo.mjs", "web"], {
    cwd: packageDirectory,
    env: { ...process.env, NO_COLOR: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`release browser server timed out: ${stdout}${stderr}`));
    }, 5_000);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
      const match = stdout.match(/M7 browser demo: (http:\/\/127\.0\.0\.1:\d+)/);
      if (match?.[1]) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code) => {
      if (code !== null && code !== 0) {
        clearTimeout(timer);
        reject(new Error(`release browser server exited ${code}: ${stderr}`));
      }
    });
  });

  try {
    const [page, app, wasm] = await Promise.all([
      fetch(`${url}/`).then((response) => {
        assert.equal(response.status, 200);
        assert.match(response.headers.get("content-type") ?? "", /text\/html/);
        return response.text();
      }),
      fetch(`${url}/app.js`).then((response) => {
        assert.equal(response.status, 200);
        return response.text();
      }),
      fetch(`${url}/world_wasm.wasm`).then(async (response) => {
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("content-type"), "application/wasm");
        return new Uint8Array(await response.arrayBuffer());
      }),
    ]);
    assert.match(page, /M7 · демонстрационный релиз/);
    assert.match(app, /EXPECTED_CONTRACT_VERSION = 3/);
    const module = await WebAssembly.compile(wasm);
    assert.deepEqual(WebAssembly.Module.imports(module), []);
    for (const name of [
      "memory",
      "rwm_demo_snapshot",
      "rwm_demo_fuel_probe",
      "rwm_sandbox_run_uploaded",
    ]) {
      assert.ok(
        WebAssembly.Module.exports(module).some((item) => item.name === name),
        `release WASM omitted ${name}`,
      );
    }
  } finally {
    child.kill();
  }
  assert.equal(stderr, "");
}

checked("npm", ["run", "release:build"]);
const firstManifest = readFileSync(manifestPath);
checked("npm", ["run", "release:build"]);
const secondManifest = readFileSync(manifestPath);
assert.deepEqual(secondManifest, firstManifest, "two release manifests differ");

const manifest = JSON.parse(secondManifest.toString("utf8")) as Manifest;
assert.equal(manifest.schemaVersion, 1);
assert.equal(manifest.release, "0.1.0");
assert.equal(manifest.artifacts.length, 8);
for (const artifact of manifest.artifacts) {
  const bytes = readFileSync(join(releaseDirectory, artifact.path));
  assert.equal(bytes.length, artifact.bytes, `${artifact.path} length differs`);
  assert.equal(hash(bytes), artifact.sha256, `${artifact.path} hash differs`);
}
assert.equal(
  statSync(join(releaseDirectory, "rwm-world-disk.img")).size,
  1024 * 1024,
);

const temporaryRoot = mkdtempSync(join(tmpdir(), "rwm-m7-release-"));
const packageCopy = join(temporaryRoot, "package");
try {
  cpSync(releaseDirectory, packageCopy, { recursive: true });
  const tour = checked(process.execPath, [join(packageCopy, "demo.mjs"), "tour"]);
  for (const line of [
    "--- Boot 1 of 3 ---",
    "--- Boot 2 of 3 ---",
    "--- Boot 3 of 3 ---",
    "Tour result: PASS",
    "Boot 3 recovered uncertainty and refused to invent a safe retry.",
  ]) {
    assert.ok(tour.stdout.includes(line), `release tour omitted ${line}`);
  }
  await browserSmoke(packageCopy);
} finally {
  rmSync(temporaryRoot, { recursive: true, force: true });
}

console.log("M7 packaged demonstration release");
console.log("---------------------------------");
console.log("Release version: 0.1.0");
console.log(`Source commit: ${manifest.sourceCommit}`);
console.log(`Source tree in manifest: ${manifest.sourceDirty ? "DIRTY" : "CLEAN"}`);
console.log("Release builds compared: 2");
console.log("Artifact manifests: byte-identical");
console.log(`Manifest entries verified: ${manifest.artifacts.length}`);
console.log("Packaged QEMU boots: 3");
console.log("Packaged browser HTTP routes: PASS");
console.log("Packaged browser WASM ambient imports: 0");
console.log(
  `Manifest SHA-256: ${hash(secondManifest)}`,
);
console.log("Result: PASS");
