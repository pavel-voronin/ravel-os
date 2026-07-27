import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

function run(command: string, args: readonly string[]): void {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    stdio: "inherit",
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with ${result.status}`);
  }
}

run(process.execPath, [
  "--test",
  "--experimental-strip-types",
  "tests/conformance.test.ts",
]);
run("cargo", ["test", "--locked", "-q", "-p", "world-core", "conformance_"]);

const fixture = JSON.parse(
  readFileSync(
    new URL("../conformance/v0a-overlap.json", import.meta.url),
    "utf8",
  ),
) as {
  readonly coverage: {
    readonly comparedTransitions: readonly string[];
    readonly comparedDerivations: readonly string[];
    readonly typescriptOnlyTransitions: readonly string[];
  };
};

console.log("V0A TS ↔ Rust independent implementation overlap");
console.log("------------------------------------------------");
console.log("Compared transitions:");
for (const item of fixture.coverage.comparedTransitions) {
  console.log(`  ✓ ${item}`);
}
console.log("Compared deterministic derivations:");
for (const item of fixture.coverage.comparedDerivations) {
  console.log(`  ✓ ${item}`);
}
console.log("Still TypeScript-only:");
for (const item of fixture.coverage.typescriptOnlyTransitions) {
  console.log(`  - ${item}`);
}
console.log(
  "Scope: independent agreement only for the listed overlap; this is not full runtime equivalence.",
);
console.log("Result: PASS");
