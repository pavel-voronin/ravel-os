import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const artifactPath =
  "target/wasm32-unknown-unknown/release/world_wasm.wasm";
const maximumArtifactBytes = 4 * 1024 * 1024;

execFileSync(
  "cargo",
  [
    "build",
    "--locked",
    "-p",
    "world-wasm",
    "--target",
    "wasm32-unknown-unknown",
    "--release",
  ],
  { stdio: "inherit" },
);

const bytes = readFileSync(artifactPath);
const module = await WebAssembly.compile(bytes);
const imports = WebAssembly.Module.imports(module);
const exports = WebAssembly.Module.exports(module);
assert.deepEqual(imports, [], "outer browser module gained ambient imports");
assert.ok(
  bytes.length <= maximumArtifactBytes,
  `browser artifact ${bytes.length} exceeds ${maximumArtifactBytes} bytes`,
);

for (const name of [
  "memory",
  "rwm_sandbox_sample",
  "rwm_sandbox_upload_buffer",
  "rwm_sandbox_upload_capacity",
  "rwm_sandbox_run_uploaded",
]) {
  assert.ok(exports.some((item) => item.name === name), `missing export ${name}`);
}

interface SandboxExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  rwm_sandbox_sample: (sample: number) => number;
  rwm_sandbox_upload_buffer: () => number;
  rwm_sandbox_upload_capacity: () => number;
  rwm_sandbox_run_uploaded: (length: number, scenario: number) => number;
}

const instance = await WebAssembly.instantiate(module);
const api = instance.exports as SandboxExports;
for (const sample of [0, 1, 2, 3, 4]) {
  assert.notEqual(api.rwm_sandbox_sample(sample), 0);
}
assert.equal(api.rwm_sandbox_sample(5), 0);

const buildRoot = "target/wasm32-unknown-unknown/release/build";
const counterPath = readdirSync(buildRoot)
  .filter((entry) => entry.startsWith("world-sandbox-"))
  .map((entry) => join(buildRoot, entry, "out", "counter.wasm"))
  .find((candidate) => {
    try {
      readFileSync(candidate);
      return true;
    } catch {
      return false;
    }
  });
assert.ok(counterPath, "generated counter actor is missing");
const counter = readFileSync(counterPath);
assert.ok(counter.length <= api.rwm_sandbox_upload_capacity());
const pointer = api.rwm_sandbox_upload_buffer();
new Uint8Array(api.memory.buffer, pointer, counter.length).set(counter);
assert.notEqual(api.rwm_sandbox_run_uploaded(counter.length, 0), 0);

console.log("M2 browser artifact");
console.log("-------------------");
console.log(`Artifact bytes: ${bytes.length}`);
console.log(`Ambient imports: ${imports.length}`);
console.log("Bundled actor scenarios: 5");
console.log("Uploaded actor executions: 1");
console.log("Nested interpreter: PASS");
console.log("Result: PASS");
