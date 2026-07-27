import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

interface Run {
  readonly stdout: string;
  readonly stderr: string;
}

function runTypeScript(entrypoint: string): Run {
  const result = spawnSync(
    process.execPath,
    ["--experimental-strip-types", entrypoint],
    {
      cwd: process.cwd(),
      encoding: "utf8",
    },
  );
  if (result.status !== 0) {
    process.stderr.write(result.stderr);
    throw new Error(`${entrypoint} exited with ${result.status}`);
  }
  return { stdout: result.stdout, stderr: result.stderr };
}

function threeRuns(entrypoint: string): readonly Run[] {
  return [
    runTypeScript(entrypoint),
    runTypeScript(entrypoint),
    runTypeScript(entrypoint),
  ];
}

const machineRuns = threeRuns("demo/machine.ts");
const humanRuns = threeRuns("demo/cli.ts");

assert.equal(machineRuns[0]?.stdout, machineRuns[1]?.stdout);
assert.equal(machineRuns[1]?.stdout, machineRuns[2]?.stdout);
assert.equal(humanRuns[0]?.stdout, humanRuns[1]?.stdout);
assert.equal(humanRuns[1]?.stdout, humanRuns[2]?.stdout);

const projection = JSON.parse(machineRuns[0]?.stdout ?? "{}") as {
  readonly semanticIds: Readonly<Record<string, string>>;
  readonly stateHashes: Readonly<Record<string, string>>;
  readonly trace: readonly unknown[];
};

console.log("V0A deterministic replay check");
console.log("------------------------------");
console.log("Processes per artifact: 3");
console.log(`Semantic IDs compared: ${Object.keys(projection.semanticIds).length}`);
console.log(`State hashes compared: ${Object.keys(projection.stateHashes).length}`);
console.log(`Trace steps compared: ${projection.trace.length}`);
console.log("Machine projection: byte-identical");
console.log("Human demo transcript: byte-identical");
console.log("Result: PASS");
