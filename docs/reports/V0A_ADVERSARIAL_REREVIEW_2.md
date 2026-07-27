# Independent V0A adversarial re-review 2

Verdict: **ADVERSARIAL RE-REVIEW FAIL**

Date received: 2026-07-27

## Identity

- Tested source candidate:
  `ef01d642473259000cd9044c4211bc5745b6e62e`
- Evidence-only commit:
  `689e9555be2b9a7f09f82c02bcaa262c4e90daf2`
- Evidence commit's sole parent: exact source candidate `ef01d642`
- Historical baseline:
  `d9d3e55a9d37d8176f8b6aac5ecbba095f600450`
- Builder result at source candidate: schema-3 `SELF-GATE PASS`
- Independent result: `ADVERSARIAL RE-REVIEW FAIL`
- M1 clearance: **NO**

The original `ADVERSARIAL AUDIT FAIL` and first
`ADVERSARIAL RE-REVIEW FAIL` remain fail and are not relabeled.

## Blocking counterexamples

### 1. Byte-identical array semantics depended on inherited behavior

The reviewer reproduced two minimal traces:

1. `create_actor` used `sendTargets: ["missing-target"]`. With the ordinary
   array it returned `Rejected(UnknownSendTarget:missing-target)`. After the
   same array inherited a `Symbol.iterator` yielding no elements, the same 277
   canonical bytes produced `Applied`; the actor was created without the
   expected send capability.
2. A canonical `TurnContext` contained a valid
   `EffectPort/SubmitIntent` capability. With ordinary rights it evaluated as
   `Committed`. After the rights array inherited `includes() => false`, the
   same 772 canonical bytes evaluated as
   `Fault(InvalidCapabilityOperation)`.

The strict canonicalizer correctly described own array elements, but runtime
schema, transition, and evaluator paths subsequently called inherited array
iterators and methods. The earlier object-field regressions were fixed, but
the same prototype dependency remained for arrays. This falsified I2 and I16
and left ADR 0002 and ADR 0004 incomplete.

### 2. Trusted publication overflowed a valid head generation

`Number.MAX_SAFE_INTEGER` was a valid current `SystemHead.generation`.
`buildTransitionPlan` incremented it to `9007199254740992` without validation.
The resulting head failed `isValidHead`, yet all four storage microsteps
accepted it. Recovery ignored the invalid published slot and returned the
before-state after the complete plan.

Trusted publication therefore constructed a plan that could not refine a
completed transition to the after-state. This violated the I17 publication
boundary and contradicted ADR 0005's safe-integer and trusted-plan rules.

## Disposition of the five historical blockers

1. **Fork reused claim authority — repaired.** Owner checks, forged-reference
   rejection, lifecycle uniqueness, and independent Rust overlap passed.
2. **Non-JSON hashing/runtime domain — original scalar and malformed-value
   traces repaired, but the broader blocker remained open.** Accepted arrays
   retained prototype behavior absent from canonical bytes.
3. **Caller-selected `OutOfFuel` — repaired.** Caller fuel was rejected and
   trusted fixed fuel retained deterministic behavior.
4. **Inherited prototype properties — only partially repaired.** Exact
   `Object.prototype.kind` traces passed, but inherited array iterator and
   method traces changed results.
5. **Invalid publication/recovery roots — prior malformed-root cases were
   repaired, but trusted publication remained incomplete.** Generation
   overflow produced an invalid head and a completed plan recovered Before.

## ADR and invariant disposition

- ADR 0001: supported.
- ADR 0002: not fully accepted because an accepted canonical array retained
  hidden prototype-dependent meaning.
- ADR 0003: supported.
- ADR 0004: not accepted because semantic array reads used the prototype
  chain.
- ADR 0005: not accepted because trusted planning could construct an invalid
  next generation.

I2 and I16 were directly falsified by byte-identical clean/polluted array
traces. I17 was violated at the trusted publication boundary.

## Commands and reviewer evidence

- `npm ci` — exit 0.
- `npm run gate:v0a` from the exact clean detached source candidate — exit 0.
- Machine result: schema 3, `SELF-GATE PASS`, `cleanAtStart: true`,
  `independentAudit: false`, and the exact candidate SHA.
- Replacing `cargo` with a process returning 73 made the gate exit 1 and write
  `SELF-GATE FAIL`; failure propagation worked.
- An independent runtime harness reproduced both array-prototype traces.
- An independent storage harness checked 1063 missing/extra-field mutations
  and reproduced generation overflow.
- Ordinary durability traces remained `0–3: Before, 4: After`.
- Targeted TypeScript/Rust post-claim authorization passed.

The reviewer confirmed three-process determinism, 18 distinct killed mutants,
the declared main explorer counts, the prior focused subspace counts, ordinary
crash-prefix evidence, narrow independent Rust coverage, and honest demo scope.
The mutation set and prototype subspace did not cover the two new defect
classes.

## Non-blocking risks retained

- capability target mismatch across lineage;
- weak observation-to-evidence binding;
- hashes omit alias identity;
- no cancellation or compensation;
- trusted TypeScript evaluator;
- abstract whole-root and atomic-head storage;
- no real adapter, WebAssembly actor, or kernel;
- unspecified deep-nesting bound and propagated `RangeError`;
- limited TypeScript/Rust canonicalization agreement.

## Required remediation before another review

1. Traverse every semantic array through own dense index descriptors and
   length, never through inherited iterators or helper methods.
2. Add both exact byte-identical array-prototype regressions, a matching
   mutant, and focused explorer coverage.
3. Reject maximum-safe generation before constructing storage steps; validate
   the complete next head and reject invalid `BufferHead` operands.
4. Add generation-exhaustion regression, mutant, and refinement evidence.
5. Run a new clean self-gate and request another independent re-review.

## Verdict

**ADVERSARIAL RE-REVIEW FAIL** for
`ef01d642473259000cd9044c4211bc5745b6e62e`.

**M1 may resume: NO.**
