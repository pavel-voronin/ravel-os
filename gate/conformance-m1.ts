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
  "tests/m1-portable-conformance.test.ts",
]);
run("cargo", ["test", "--locked", "-q", "-p", "world-core", "conformance_"]);

const fixture = JSON.parse(
  readFileSync(
    new URL("../conformance/m1-portable.json", import.meta.url),
    "utf8",
  ),
) as {
  readonly coverage: {
    readonly comparedTransitions: readonly string[];
    readonly comparedDerivations: readonly string[];
    readonly outsideM1PortableScope: readonly string[];
  };
};

console.log("M1 TypeScript ↔ Rust portable runtime agreement");
console.log("------------------------------------------------");
console.log("Compared transitions:");
for (const item of fixture.coverage.comparedTransitions) {
  console.log(`  ✓ ${item}`);
}
console.log("Compared deterministic derivations:");
for (const item of fixture.coverage.comparedDerivations) {
  console.log(`  ✓ ${item}`);
}
console.log("Explicitly outside the portable M1 overlap:");
for (const item of fixture.coverage.outsideM1PortableScope) {
  console.log(`  - ${item}`);
}
console.log(
  "Scope: complete agreement for the implemented portable M1 transition subset; no global proof is claimed.",
);
console.log("Result: PASS");
