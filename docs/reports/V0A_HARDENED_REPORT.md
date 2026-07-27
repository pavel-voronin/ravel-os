# Milestone report: V0A-HARDENED third repaired candidate

Status: **SELF-GATE PASS**

> Historical builder evidence for source candidate `7b0b089`. Independent
> re-review 3 later returned FAIL. Its concrete findings were repaired under
> ADR 0006–0008; by project-owner direction, another V0A re-review is deferred
> and M1 progress no longer implies the V0A-HARDENED label.

## Identity

- Tested source candidate:
  `7b0b089dbe3613d5a6759b87f558a2249da325c8`
- Baseline: annotated tag `v0a-baseline` at
  `d9d3e55a9d37d8176f8b6aac5ecbba095f600450`
- Date and timezone: 2026-07-27, Asia/Makassar
- Builder: primary Codex development thread
- First independent audit of candidate `e0aa438`: **FAIL**
- First independent re-review of candidate `29be2f4`: **FAIL**
- Second independent re-review of candidate `ef01d64`: **FAIL**
- Independent review of this candidate: **Not performed**
- Machine result: `gate-results/V0A_HARDENED.json`, schema version 4

The gate runner verified a clean worktree at the exact tested source candidate.
No dirty-tree override was used.

This self-gate does not erase or relabel any failed independent review. It
records builder evidence that all five known blockers now have direct repairs.
Only another fresh independent review can clear V0A-HARDENED and allow M1 to
resume.

## Human-readable result

The main demonstration remains intentionally simple. One reversible world
receives an observation, forks into two branches, and computes the same
proposed outside action in both. Only one branch can reserve the next position
on the external commitment line. The stale branch is rejected without state
change, and the winning result can be explained through its claim, capability,
actor turn, delivered message, and original observation.

The repaired candidate additionally demonstrates six negative properties:

1. A post-claim fork can see historical intent status but cannot dispatch or
   resolve its parent's claim.
2. Values outside portable canonical JSON cannot enter commands, semantic
   hashes, invariant-valid state, or recovered roots through coercion.
3. A public caller cannot force `OutOfFuel`; the trusted runtime supplies the
   fixed V0A policy.
4. Inherited JavaScript properties, array iterators, and array methods cannot
   become, hide, or authorize command/evaluator operands, and identifiers such
   as `__proto__` cannot alias record-map prototypes.
5. A content hash proves bytes, not state validity: publication and recovery
   also require the exact runtime schema and every logical invariant.
6. Publication at the maximum safe head generation is rejected before a
   storage plan exists, and the storage machine refuses an invalid next head.

In popular terms: copying a world does not copy the right to spend reality;
two different values cannot hide under one integrity hash; the caller has no
hidden “make this actor fail” button; changing JavaScript's ambient prototype
does not rewrite an object or array; a correctly sealed box is still rejected
if what is inside is not a valid world-machine state; and a full generation
counter cannot silently wrap into an unrecoverable publication.

The external receipt remains simulated. No real adapter, browser runtime,
WebAssembly actor, or hardware kernel participates in V0A.

## Commands and results

The following commands were orchestrated by `npm run gate:v0a`:

| Command | Exit | Result |
| --- | ---: | --- |
| `npm ci` | 0 | Reinstalled the locked dependency set; zero reported vulnerabilities |
| `npm run demo:v0a --silent` | 0 | Human fork/materialization/provenance scenario completed |
| `npm run determinism:v0a` | 0 | Three fresh processes produced byte-identical semantic projections and transcripts |
| `npm run verify` | 0 | TypeScript check and 36 tests passed; 6 Rust tests passed; `wasm32-wasip1` checking passed |
| `npm run conformance:v0a` | 0 | 3 TypeScript and 3 filtered independent Rust overlap tests passed |
| `npm run explore:v0a` | 0 | Main finite configuration and four focused adversarial subspaces passed |
| `npm run mutation:v0a` | 0 | 20 of 20 curated architecture mutants were killed |
| `npm run refinement:v0a` | 0 | Four transitions recovered as exact before/after at all modeled prefixes; invalid candidates, publication, and generation exhaustion were rejected |
| `npm run gate:v0a` | 0 | Wrote schema-4 machine result with `SELF-GATE PASS` |

Recorded tool versions were Node.js 24.14.1, npm 11.11.0, and Rust 1.96.0.

The determinism check compared 4 semantic IDs, 4 state hashes, and 5 trace
steps across three separate processes.

## Bounded exploration

### Main claim race

- Configuration: 2 worlds, 1 domain, 1 shared intent, 3 outcomes
- Maximum depth: 4
- Reachable states: 11
- Explored transitions: 20
- Rejected transitions: 10
- Deduplicated states: 0
- Invariant violations: 0

### Focused adversarial subspaces

| Subspace | Bound | Evaluated | Required evidence |
| --- | ---: | ---: | --- |
| Fork after reservation | Depth 2 | 3 transitions | 1 child dispatch ownership rejection |
| Fork after dispatch | Depth 2 | 7 transitions | 3 child outcome ownership rejections |
| Invalid JSON observation ingress | Depth 1 | 4 transitions | 4 invalid-value rejections |
| Trusted versus caller fuel | Depth 1 | 2 transitions | 1 caller-override rejection |
| Prototype semantics | 4 fixed inputs | 8 evaluations | 4 clean/polluted stable-result pairs |

These results are exhaustive only for their printed finite configurations and
bounds. They are not a global proof and do not cover all V0A transitions or
all possible host mutations.

## Curated mutations

| Mutant | Broken rule | Killing test/check | Result |
| --- | --- | --- | --- |
| `duplicate-frontier-position` | I7: two branches reserve one position | Duplicate-claim structural invariant | KILLED |
| `claim-leaves-world-cursor-stale` | I8: domain advances without winner | Winning-world incorporation invariant | KILLED |
| `fault-applies-partial-turn-delta` | I12: fault installs new state | Fault `stateBefore` equality | KILLED |
| `outcome-before-dispatch-started` | I10: outcome precedes dispatch | Lifecycle history invariant | KILLED |
| `world-identity-pollutes-execution-hash` | I2: history identity changes computation | Equivalent-fork hash comparison | KILLED |
| `provenance-drops-observation-delivery-edge` | I13: envelope loses origin | Observation reachability invariant | KILLED |
| `split-world-domain-publication` | I17: recovery exposes hybrid state | Refinement and claim structure | KILLED |
| `recovery-accepts-corrupt-root` | I17: recovery trusts corrupt content | Root content-hash verification | KILLED |
| `canonicalizer-coerces-non-json` | I17: `NaN` hashes as `null` | Strict JSON and recovery validation | KILLED |
| `semantic-id-uses-host-nondeterminism` | I16: host UUID enters identity | Same-input ID comparison | KILLED |
| `fork-shares-mutable-containers` | I15: siblings share mutable storage | Identity and sibling-isolation check | KILLED |
| `fork-reuses-live-claim-authority` | I5/I7/I10/I13: child advances parent claim | Owner guard and provenance invariant | KILLED |
| `capability-amplifies-rights` | I4: capability gains unknown right | Target-compatible rights invariant | KILLED |
| `rejected-command-mutates-state` | I3: rejection changes state | Rejected-command hash comparison | KILLED |
| `caller-controls-step-fuel` | I11: caller chooses evaluator budget | Command shape and override rejection | KILLED |
| `prototype-inherited-discriminant` | I2/I16: prototype changes canonical input meaning | Own-field regression and bounded pair | KILLED |
| `recovery-accepts-schema-invalid-root` | I17: `{}` is treated as `SystemState` | Runtime root/state schema | KILLED |
| `publication-accepts-invariant-invalid-root` | I17: impossible frontier is published | Pre-publication invariants | KILLED |
| `array-prototype-controls-semantics` | I2/I16: inherited iterator/method changes canonical array meaning | Descriptor/index traversal and two bounded pairs | KILLED |
| `publication-overflows-head-generation` | I17: safe generation overflows into invalid head | Pre-plan exhaustion guard and head validation | KILLED |

All 17 invariants retain an enforcement location, positive scenario, minimal
wrong implementation, killing evidence, explorer/refinement disposition, and
stated limitation in `docs/INVARIANT_COVERAGE.md`.

## Independent oracle coverage

Independent Rust code compares:

- external-delivery semantic ID;
- actor-output intent semantic ID;
- frontier-claim semantic ID;
- `fork_world` owned-container isolation;
- winning `claim_effect`;
- stale competing `claim_effect` rejection;
- post-claim child rejection by `mark_dispatch_started`.

The following remain TypeScript-only:

- complete `create_world` history;
- `create_actor` and bootstrap capability;
- `append_observation`;
- complete `deliver_observation` envelope and provenance;
- successful and faulted `step_actor`;
- dispatch history and provenance;
- `record_effect_outcome`;
- `declare_external_evidence`;
- execution, history, and world-head projections;
- storage publication and recovery.

Rust independently covers the repaired fork/claim authorization boundary, but
not JavaScript runtime schemas, prototype independence, recovery, or actor fuel.
General TS↔Rust canonical-byte equivalence is not claimed beyond the listed
shared fixtures.

## Durability refinement

| Transition | Crash prefixes | Allowed recoveries | Result |
| --- | ---: | --- | --- |
| `step_actor` | 5 | Exact canonical before or after | PASS |
| `fork_world` | 5 | Exact canonical before or after | PASS |
| `claim_effect` | 5 | Exact canonical before or after | PASS |
| `record_effect_outcome` | 5 | Exact canonical before or after | PASS |

Additional named checks:

- torn head: rejected;
- content-corrupt root under a valid-shaped head: rejected;
- malformed/non-finite head: ignored;
- content-hash-correct `{}` root: ignored;
- shape-valid but invariant-invalid root: ignored;
- shape-valid but invariant-invalid publication: rejected before planning;
- maximum-safe generation exhaustion: rejected before planning;
- directly supplied invalid `BufferHead`: rejected.

The publication model still uses an abstract immutable whole-system root and
an atomic checksummed head slot.

## Architecture decisions and repair history

Five `Proposed` ADRs now make the repaired rules explicit:

- ADR 0001: claim authority remains with the reserving world;
- ADR 0002: durable values are restricted to canonical JSON;
- ADR 0003: turn fuel is a trusted runtime policy;
- ADR 0004: semantic reads use own JSON properties;
- ADR 0005: storage boundaries validate exact runtime schemas and invariants.

They strengthen or clarify I2, I3, I5, I7, I10, I11, I13, I16, and I17. The
baseline and all three failed audit verdicts remain unchanged. The ADRs remain
proposed until independent review evaluates their normative text and evidence.

Second-repair commits:

- `1c70757` — exact runtime command/state schemas and own-field actor semantics;
- `f2adacb` — strict head/root validation and pre-publication invariants;
- `95ece1a` — prototype-safe semantic record maps;
- `9b68ddf` — regressions, 18 mutants, explorer, and refinement evidence;
- `ef01d64` — exact source candidate with ADRs and recorded failed re-review.

Third-repair commits:

- `0e16d2b` — descriptor/index array semantics across model, durability, and
  demo, plus exact command/evaluator regressions;
- `f784a15` — generation exhaustion and invalid-`BufferHead` rejection;
- `00cc2a3` — two new mutants, expanded prototype subspace, and refinement
  evidence;
- `8b74488` — canonical array length descriptor validation;
- `7b0b089` — exact source candidate with updated ADRs and the retained second
  re-review FAIL.

## Limitations and unresolved risks

- The actor evaluator remains trusted TypeScript rather than a
  capability-enforcing WebAssembly sandbox.
- The explorer consists of one small main graph plus four focused subspaces.
  Creation, capability operations, general fault composition, storage
  microsteps, and arbitrary prototype mutations are not one exhaustive space.
- Rust agreement remains narrow. JavaScript schemas, recovery, actor
  evaluation, and most provenance transitions have no independent
  implementation.
- Current Rust serialization is not claimed to match the TypeScript
  canonicalizer for every JSON value. Negative zero, decimal rendering, and
  Unicode key ordering require an explicit portable canonicalization decision
  before the overlap expands.
- Canonical JSON hashes logical content, not in-memory alias identity.
- Deeply nested inputs can reach the JavaScript call-stack limit; the supported
  maximum nesting depth is not yet specified.
- Capability lineage target equality is not yet validated because capability
  derivation commands do not exist.
- Observation-to-evidence association is structural and does not prove an
  external source statement true.
- Storage assumes immutable whole-system roots and an abstract atomic head
  slot; real concurrency, flush, filesystem, block-device, and power-loss
  behavior are untested.
- There is no real adapter, cancellation/compensation transition, WebAssembly
  actor, browser runtime, QEMU image, or bootable kernel.
- Twenty curated mutants demonstrate sensitivity only to twenty selected
  wrong implementations.

## Required adversarial questions

### 1. What incorrect implementation could the tests still miss?

A new semantic field could accidentally use an ordinary property or array
method and reopen a prototype channel outside the four fixed bounded inputs. A future
adapter could also call the external system after changing
`DispatchStarted` in memory but before its durable head is flushed. The
abstract model and simulated adapter could pass separately while their physical
ordering is wrong.

Other plausible misses include alias-only corruption with unchanged JSON
content, capability derivation across mismatched targets, host nondeterminism
stable across three runs, excessively deep inputs, and true writer races.

### 2. What is checked by an independent oracle?

Rust independently checks three semantic IDs, fork ownership isolation, claim
winner/stale-loser behavior, and post-claim child dispatch rejection.

Strict JavaScript JSON/schema validation, prototype independence, recovery,
actor fuel, full lifecycle history, outcomes, and most provenance remain
TypeScript-only.

### 3. What minimal trace is currently most dangerous?

The highest-risk external-boundary trace remains:

1. reserve an external frontier position;
2. durably record unique owner `DispatchStarted`;
3. let the external system accept the request;
4. crash before recording the outcome;
5. recover with only dispatch evidence.

The correct result is explicit uncertainty, never automatic retry or invented
success. V0A has no real adapter/reboot integration to demonstrate it.

For the next re-review, both object-prototype traces, both array-prototype
traces, malformed storage/publication traces, and maximum-generation exhaustion
must be reconstructed independently rather than trusted through named tests.

### 4. Which rules changed after the baseline?

ADR 0001 made claim progression owner-bound. ADR 0002 established strict
canonical JSON. ADR 0003 assigned fuel to trusted runtime policy. ADR 0004
excluded inherited JavaScript properties from semantic JSON fields and record
maps, and now defines semantic arrays by own length/index descriptors. ADR 0005
required exact state/head/root schemas and full logical validation at
publication and recovery, and now rejects generation exhaustion before a plan
and invalid heads at the storage boundary.

### 5. What prevents this gate from being considered complete?

Nothing prevents the repaired **self-gate** from being complete at
`7b0b089dbe3613d5a6759b87f558a2249da325c8`: every required command passed.

V0A-HARDENED still cannot clear its release boundary or resume M1 because all
three independent reviews returned FAIL and no fresh independent review of
this third repaired candidate has passed.

## Verdict

**SELF-GATE PASS** for
`7b0b089dbe3613d5a6759b87f558a2249da325c8`.

All five known blockers have direct repairs, ordinary regressions, curated
mutants, declared bounded or refinement evidence, and independent Rust overlap
where applicable. This remains builder evidence, not an independent audit or
global proof.

Development stops here pending another fresh adversarial review.
