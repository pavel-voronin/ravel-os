# Independent V0A adversarial re-review 1

Verdict: **ADVERSARIAL RE-REVIEW FAIL**

Date received: 2026-07-27

## Identity

- Tested source candidate:
  `29be2f4fb6999f014fc3e11c0f894abfcd612085`
- Evidence-only commit:
  `09f6f4e78e5b19dd31bb9f873d3d0c7a99a79998`
- Evidence commit's sole parent: exact source candidate `29be2f4`
- Historical baseline:
  `d9d3e55a9d37d8176f8b6aac5ecbba095f600450`
- Original failed candidate:
  `e0aa4389b06a8fd2e9328a8ed7b19c7267d22119`
- Builder result at source candidate: `SELF-GATE PASS`
- Independent result: `ADVERSARIAL RE-REVIEW FAIL`
- M1 clearance: **NO**

The first `ADVERSARIAL AUDIT FAIL` remains fail and is not relabeled.

## Blocking counterexamples

### 1. Byte-identical turn and command semantics depended on `Object.prototype`

Actor trace:

1. construct a canonical `TurnContext` whose payload is `{amount: 1}` and has
   no own `kind`;
2. record `canonicalize(context)`;
3. observe `evaluateActor` return `DeterministicFault`;
4. install non-enumerable `Object.prototype.kind = "increment"`;
5. observe unchanged canonical bytes but a `Committed` result with
   `{counter: 1}`.

The public-command trace used an object with no own `kind`. It was first
rejected as `UnknownCommand:undefined`; after installing
`Object.prototype.kind = "step_actor"`, the same canonical object was applied
as `step_actor`.

The canonicalizer correctly encoded only own JSON properties, while the
evaluator and command dispatcher used ordinary inherited JavaScript property
reads. This directly falsified I2 and demonstrated a current ambient input
channel under I16 rather than merely the future absence of a WASM sandbox.

### 2. Publication and recovery admitted malformed or invariant-invalid roots

The reviewer reproduced:

- a higher-generation head with correct checksum and content hash for `{}`;
  recovery selected `{}` instead of the lower valid `SystemState`;
- roots whose map fields were arrays; the old invariant checker and recovery
  admitted values that were not `SystemState`;
- a shape-looking state whose frontier was changed to `99` without a claim;
  the invariant checker rejected it, but `buildTransitionPlan` accepted and
  published it, after which recovery returned the invalid root;
- malformed heads with missing fields or `generation: NaN`; recovery threw
  `InvalidJsonValue` instead of ignoring the invalid slot.

Publication checked only hashes. Recovery checked checksum, record presence,
and content hash but had no full runtime `SystemState` schema and did not run
logical invariants. This falsified I17 and the invalid-slot/root rules in the
storage contract.

## Disposition of the original three blockers

1. **Fork reused claim authority — repaired.** Post-reservation and
   post-dispatch children cannot progress the owner's claim. Forged
   world/intent/domain/position combinations are rejected without state
   change, duplicate lifecycle records are invalid, and the independent Rust
   overlap passed.
2. **NaN/null collision — the original counterexample is repaired.** The
   reviewed candidate rejects the enumerated non-JSON values at hashing,
   ingress, invariant, and storage boundaries. ADR 0002 could not yet be
   accepted as a whole because prototype-dependent meaning and malformed
   canonical roots remained.
3. **Caller-selected `OutOfFuel` — repaired.** Normal increment commits,
   caller `fuel: 0` is rejected without mutation, actor definitions have no
   normative override, and cost `11` deterministically faults against trusted
   fuel `10`.

## ADR disposition

- **ADR 0001:** supported by implementation, TypeScript regressions,
  invariants, and independent Rust overlap.
- **ADR 0002:** original NaN repair supported, but not acceptable as a complete
  runtime/durable semantics decision at this candidate.
- **ADR 0003:** trusted fixed fuel boundary implemented as described; no hidden
  per-turn selection channel found.

## Commands and reviewer evidence

- `npm ci` — exit 0.
- `npm run gate:v0a` from clean detached `29be2f4` — exit 0.
- Gate contents: 25 TypeScript tests, 6 Rust tests, WASI check, 15/15 mutants.
- Machine result: schema 2, `SELF-GATE PASS`, `cleanAtStart: true`,
  `independentAudit: false`, exact candidate SHA.
- Replacing `cargo` with a process returning 73 made the complete gate exit 1
  and record `V0A-HARDENED FAIL`; failure propagation worked.
- A separate adversarial script reproduced both new blockers.
- The isolated Rust post-claim authorization test passed.
- The reviewed working tree was not modified.

The reviewer confirmed that determinism used separate processes, all four
declared explorer spaces had the printed exact counts, all 15 mutants
represented named wrong behavior, and all five crash prefixes for four
transitions were exercised. The malformed-root space was absent. The demo
honestly described its simulated receipt and missing adapter/kernel.

## Non-blocking risks retained

- capability parent/child target mismatch;
- weak observation-to-evidence binding;
- missing cancellation and compensation;
- trusted TypeScript evaluator;
- whole-root storage abstraction;
- no real adapter, WASM actor, or kernel;
- deeply nested values around depth 20,000 can propagate `RangeError`, while
  the supported depth remains undocumented;
- Rust `serde_json::to_string` is not a general canonical-byte equivalent for
  TypeScript across negative zero, some decimal spellings, and Unicode key
  ordering. This lies outside the currently declared overlap but must be
  resolved before M1 conformance expands.

## Required remediation before another review

1. Add complete runtime validators for `SystemState` and `SystemHead`.
2. Apply validation in initialization, transition planning, and recovery;
   reject invalid publication and skip malformed/invalid recovery candidates
   predictably.
3. Read JSON discriminants and operands only as own data properties; require a
   public command to have its own valid `kind`.
4. Add regressions for `{}` roots, array-backed maps, invariant-invalid
   publication, malformed heads, and both prototype-pollution traces.
5. Add matching mutants and gate evidence, run a new clean self-gate, then
   request another independent re-review.

## Verdict

**ADVERSARIAL RE-REVIEW FAIL** for
`29be2f4fb6999f014fc3e11c0f894abfcd612085`.

**M1 may resume: NO.**
