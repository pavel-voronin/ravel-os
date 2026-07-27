import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

const wasmPath =
  "target/wasm32-unknown-unknown/release/world_wasm.wasm";

interface DemoExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  rwm_demo_contract_version: () => number;
  rwm_demo_snapshot: (stage: number) => number;
  rwm_demo_claim_fingerprint: () => number;
  rwm_demo_fuel_probe: () => number;
  rwm_sandbox_sample: (sample: number) => number;
  rwm_sandbox_upload_buffer: () => number;
  rwm_sandbox_upload_capacity: () => number;
  rwm_sandbox_run_uploaded: (moduleLength: number, scenario: number) => number;
}

function decode(encoded: number) {
  const value = encoded >>> 0;
  return {
    invalid: (value & 0x80000000) !== 0,
    stage: value & 0x0f,
    worldCount: (value >>> 4) & 0x0f,
    frontier: (value >>> 8) & 0x0f,
    claimCount: (value >>> 12) & 0x0f,
    branchAStatus: (value >>> 16) & 0x03,
    branchBStatus: (value >>> 18) & 0x03,
    loserResult: (value >>> 20) & 0x03,
    outcomeResult: (value >>> 22) & 0x03,
    provenanceComplete: ((value >>> 24) & 0x01) === 1,
  };
}

function decodeFuelProbe(encoded: number) {
  const value = encoded >>> 0;
  return {
    required: value & 0xff,
    available: (value >>> 8) & 0xff,
    faulted: ((value >>> 16) & 0x01) === 1,
    intentCount: (value >>> 17) & 0x0f,
    statePreserved: ((value >>> 21) & 0x01) === 1,
  };
}

function decodeSandbox(encoded: number) {
  const value = encoded >>> 0;
  return {
    outcome: value & 0x0f,
    effectPresent: ((value >>> 4) & 0x01) === 1,
    replayEqual: ((value >>> 5) & 0x01) === 1,
    statePreserved: ((value >>> 6) & 0x01) === 1,
    importDeniedBeforeTurn: ((value >>> 7) & 0x01) === 1,
    newState: (value >>> 8) & 0xffff,
    fuelExhausted: ((value >>> 24) & 0x01) === 1,
  };
}

function buildBrowserModule() {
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
    { stdio: "pipe" },
  );
  return readFileSync(wasmPath);
}

function generatedActor(name: string): Buffer {
  const buildRoot = "target/wasm32-unknown-unknown/release/build";
  const candidates = readdirSync(buildRoot)
    .filter((entry) => entry.startsWith("world-sandbox-"))
    .map((entry) => join(buildRoot, entry, "out", `${name}.wasm`));
  for (const candidate of candidates) {
    try {
      return readFileSync(candidate);
    } catch {
      // Stale build-script directories do not necessarily contain this actor.
    }
  }
  throw new Error(`generated sandbox actor ${name}.wasm was not found`);
}

async function instantiateDemo(): Promise<DemoExports> {
  const bytes = buildBrowserModule();
  const module = await WebAssembly.compile(bytes);
  assert.deepEqual(
    WebAssembly.Module.imports(module),
    [],
    "the guided core must not import ambient browser capabilities",
  );
  const instance = await WebAssembly.instantiate(module);
  return instance.exports as DemoExports;
}

test("browser WASM executes the five-stage portable scenario", async () => {
  const exports = await instantiateDemo();

  assert.equal(exports.rwm_demo_contract_version(), 3);
  assert.deepEqual(decode(exports.rwm_demo_snapshot(0)), {
    invalid: false,
    stage: 0,
    worldCount: 1,
    frontier: 0,
    claimCount: 0,
    branchAStatus: 0,
    branchBStatus: 0,
    loserResult: 0,
    outcomeResult: 0,
    provenanceComplete: false,
  });
  assert.deepEqual(decode(exports.rwm_demo_snapshot(1)), {
    invalid: false,
    stage: 1,
    worldCount: 3,
    frontier: 0,
    claimCount: 0,
    branchAStatus: 1,
    branchBStatus: 1,
    loserResult: 0,
    outcomeResult: 0,
    provenanceComplete: false,
  });
  assert.deepEqual(decode(exports.rwm_demo_snapshot(2)), {
    invalid: false,
    stage: 2,
    worldCount: 3,
    frontier: 1,
    claimCount: 1,
    branchAStatus: 2,
    branchBStatus: 1,
    loserResult: 0,
    outcomeResult: 0,
    provenanceComplete: false,
  });
  assert.deepEqual(decode(exports.rwm_demo_snapshot(3)), {
    invalid: false,
    stage: 3,
    worldCount: 3,
    frontier: 1,
    claimCount: 1,
    branchAStatus: 2,
    branchBStatus: 1,
    loserResult: 2,
    outcomeResult: 0,
    provenanceComplete: false,
  });
  assert.deepEqual(decode(exports.rwm_demo_snapshot(4)), {
    invalid: false,
    stage: 4,
    worldCount: 3,
    frontier: 1,
    claimCount: 1,
    branchAStatus: 3,
    branchBStatus: 1,
    loserResult: 2,
    outcomeResult: 1,
    provenanceComplete: true,
  });
});

test("browser WASM rejects an invalid stage and is replay-stable", async () => {
  const exports = await instantiateDemo();

  const first = exports.rwm_demo_snapshot(3);
  const second = exports.rwm_demo_snapshot(3);
  assert.equal(second, first);
  assert.equal(decode(exports.rwm_demo_snapshot(5)).invalid, true);
});

test("browser WASM exposes the shared deterministic claim fingerprint", async () => {
  const exports = await instantiateDemo();
  const fixture = JSON.parse(
    await readFile("conformance/v0a-overlap.json", "utf8"),
  ) as { claimRace: { claimId: string } };
  const expected = Number.parseInt(fixture.claimRace.claimId.slice(0, 8), 16);

  assert.equal(exports.rwm_demo_claim_fingerprint(), expected);
});

test("browser WASM exposes the trusted fuel fault without an effect", async () => {
  const exports = await instantiateDemo();

  assert.deepEqual(decodeFuelProbe(exports.rwm_demo_fuel_probe()), {
    required: 11,
    available: 10,
    faulted: true,
    intentCount: 0,
    statePreserved: true,
  });
});

test("browser WASM runs the nested sandbox success and denial matrix", async () => {
  const exports = await instantiateDemo();

  assert.deepEqual(decodeSandbox(exports.rwm_sandbox_sample(0)), {
    outcome: 1,
    effectPresent: false,
    replayEqual: true,
    statePreserved: false,
    importDeniedBeforeTurn: false,
    newState: 42,
    fuelExhausted: false,
  });
  assert.deepEqual(decodeSandbox(exports.rwm_sandbox_sample(1)), {
    outcome: 1,
    effectPresent: true,
    replayEqual: true,
    statePreserved: false,
    importDeniedBeforeTurn: false,
    newState: 42,
    fuelExhausted: false,
  });
  assert.deepEqual(decodeSandbox(exports.rwm_sandbox_sample(2)), {
    outcome: 2,
    effectPresent: false,
    replayEqual: true,
    statePreserved: true,
    importDeniedBeforeTurn: false,
    newState: 7,
    fuelExhausted: false,
  });
  assert.deepEqual(decodeSandbox(exports.rwm_sandbox_sample(3)), {
    outcome: 3,
    effectPresent: false,
    replayEqual: true,
    statePreserved: true,
    importDeniedBeforeTurn: true,
    newState: 7,
    fuelExhausted: false,
  });
  assert.deepEqual(decodeSandbox(exports.rwm_sandbox_sample(4)), {
    outcome: 4,
    effectPresent: false,
    replayEqual: true,
    statePreserved: true,
    importDeniedBeforeTurn: false,
    newState: 7,
    fuelExhausted: true,
  });
  assert.equal(exports.rwm_sandbox_sample(5), 0);
});

test("browser WASM accepts actual user module bytes through its upload buffer", async () => {
  const exports = await instantiateDemo();
  const actor = generatedActor("counter");

  assert.ok(actor.length <= exports.rwm_sandbox_upload_capacity());
  const pointer = exports.rwm_sandbox_upload_buffer();
  new Uint8Array(exports.memory.buffer, pointer, actor.length).set(actor);

  assert.deepEqual(
    decodeSandbox(exports.rwm_sandbox_run_uploaded(actor.length, 0)),
    {
      outcome: 1,
      effectPresent: false,
      replayEqual: true,
      statePreserved: false,
      importDeniedBeforeTurn: false,
      newState: 42,
      fuelExhausted: false,
    },
  );
  assert.equal(exports.rwm_sandbox_run_uploaded(0, 0), 0);
  assert.equal(exports.rwm_sandbox_run_uploaded(actor.length, 2), 0);
});
