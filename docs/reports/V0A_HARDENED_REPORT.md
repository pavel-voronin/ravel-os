# Milestone report: V0A-HARDENED repaired candidate

Status: **SELF-GATE PASS**

## Identity

- Tested candidate:
  `29be2f4fb6999f014fc3e11c0f894abfcd612085`
- Baseline: annotated tag `v0a-baseline` at
  `d9d3e55a9d37d8176f8b6aac5ecbba095f600450`
- Date and timezone: 2026-07-27, Asia/Makassar
- Builder: primary Codex development thread
- First independent audit of candidate `e0aa438`: **FAIL**
- Independent re-review of this candidate: **Not performed**
- Machine result: `gate-results/V0A_HARDENED.json`, schema version 2

The gate runner verified a clean worktree at the exact tested candidate. No
dirty-tree override was used.

This self-gate does not erase or relabel the first audit. It shows that the
three reported blockers have repairs and reproducible builder evidence. Only a
fresh independent re-review can clear the repaired gate.

## Human-readable result

The core demonstration still starts with one reversible world and forks it
into two branches. Both branches compute the same proposed external action,
but only one can reserve the next position on the external commitment line.
The stale branch is rejected without state change, and the winning result can
be explained back through its claim, capability, actor turn, delivered
message, and original observation.

The repaired candidate additionally demonstrates three negative properties:

1. A world forked after reservation can see the historical claim status but
   cannot dispatch or resolve its parent's claim.
2. Values that are not portable JSON cannot enter commands, semantic hashes,
   invariant-valid state, or recovered roots through silent coercion.
3. A public caller cannot force `OutOfFuel` by choosing a per-turn fuel value;
   fuel comes from the trusted fixed runtime policy.

In popular terms: a copied world cannot copy the right to spend reality, two
different pieces of data cannot masquerade under one integrity hash, and the
caller cannot press a hidden “make this actor fail” button.

The external receipt remains simulated. No real adapter, browser runtime, or
hardware kernel participates in V0A.

## Commands and results

The following commands were orchestrated by `npm run gate:v0a`:

| Command | Exit | Result |
| --- | ---: | --- |
| `npm ci` | 0 | Reinstalled the locked dependency set; zero reported vulnerabilities |
| `npm run demo:v0a --silent` | 0 | Human fork/materialization/provenance scenario completed |
| `npm run determinism:v0a` | 0 | Three fresh processes produced byte-identical semantic projections and transcripts |
| `npm run verify` | 0 | TypeScript check and 25 tests passed; 6 Rust tests passed; `wasm32-wasip1` checking passed |
| `npm run conformance:v0a` | 0 | 3 TypeScript and 3 filtered independent Rust overlap tests passed |
| `npm run explore:v0a` | 0 | Main finite configuration and three focused adversarial subspaces passed |
| `npm run mutation:v0a` | 0 | 15 of 15 curated architecture mutants were killed |
| `npm run refinement:v0a` | 0 | Four transitions recovered as exact before/after at every modeled crash prefix |
| `npm run gate:v0a` | 0 | Wrote schema-2 machine result with `SELF-GATE PASS` |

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

| Subspace | Bound | Explored | Required rejection evidence |
| --- | ---: | ---: | --- |
| Fork after reservation | Depth 2 | 3 transitions | 1 child dispatch ownership rejection |
| Fork after dispatch | Depth 2 | 7 transitions | 3 child outcome ownership rejections |
| Invalid JSON observation ingress | Depth 1 | 4 transitions | 4 invalid-value rejections |
| Trusted versus caller fuel | Depth 1 | 2 transitions | 1 caller-override rejection |

These are exhaustive only for their printed finite configurations and bounds.
They are not a global proof and do not cover all V0A transitions.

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

All 17 invariants retain explicit enforcement, positive scenario, wrong
implementation, killing check, explorer/refinement coverage, and limitation
entries in `docs/INVARIANT_COVERAGE.md`.

## Independent oracle coverage

Independent Rust code now compares:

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

Rust therefore independently covers the repaired fork/claim authorization
boundary, but not the JSON recovery or actor-fuel implementations.

## Durability refinement

| Transition | Crash prefixes | Allowed recoveries | Result |
| --- | ---: | --- | --- |
| `step_actor` | 5 | Exact canonical before or after | PASS |
| `fork_world` | 5 | Exact canonical before or after | PASS |
| `claim_effect` | 5 | Exact canonical before or after | PASS |
| `record_effect_outcome` | 5 | Exact canonical before or after | PASS |

Torn heads, content-corrupt roots, and valid-looking non-JSON roots are
rejected. The publication model still uses an abstract immutable whole-system
root and atomic checksummed head slot.

## Architecture changes since the original candidate

The first audit required normative clarification, so three `Proposed` ADRs were
created:

- ADR 0001: claim authority remains with the reserving world;
- ADR 0002: durable values are restricted to canonical JSON;
- ADR 0003: turn fuel is a trusted runtime policy.

They strengthen or clarify I2, I5, I7, I10, I11, I13, I16, and I17. The
baseline history was not rewritten. The ADRs remain proposed until independent
re-review evaluates both their normative text and implementation evidence.

Repair commits:

- `e9e648e` — claim-owner lifecycle authorization and TS↔Rust overlap;
- `991de54` — strict runtime JSON and recovery rejection;
- `887258e` — intrinsic fixed fuel policy;
- `29be2f4` — exact repaired gate candidate and remediation evidence.

## Limitations and unresolved risks

- The actor evaluator remains trusted TypeScript rather than a capability-
  enforcing WebAssembly sandbox.
- The explorer consists of one small main graph plus three focused subspaces.
  Creation, capability operations, general fault composition, and storage
  microsteps are not one exhaustive combined state space.
- Rust agreement remains narrow. JSON recovery, actor evaluation, and most
  provenance transitions have no independent implementation.
- Canonical JSON hashes logical content, not in-memory alias identity.
- Capability lineage target equality is not yet validated because capability
  derivation commands do not exist; the first audit classified this as
  non-blocking.
- Observation-to-evidence association is structurally validated but does not
  prove an external source statement true.
- Storage assumes immutable whole-system roots and an abstract atomic head
  slot; real concurrency, flush, filesystem, block-device, and power-loss
  behavior are untested.
- There is no real adapter, cancellation/compensation transition, WebAssembly
  actor, browser runtime, QEMU image, or bootable kernel.
- Fifteen curated mutants demonstrate sensitivity only to fifteen selected
  wrong implementations.

## Required adversarial questions

### 1. What incorrect implementation could the tests still miss?

An adapter integration could call the external system after changing
`DispatchStarted` in memory but before its durable head is flushed. The
abstract storage tests and simulated adapter could each pass independently
while their physical ordering is wrong.

Other plausible misses include alias-only corruption with unchanged JSON
content, capability derivation across mismatched targets, host nondeterminism
that stays stable during three runs, and races requiring real concurrent
writers.

### 2. What is checked by an independent oracle?

Rust independently checks three semantic IDs, fork ownership isolation, claim
winner/stale-loser behavior, and the repaired rule that a post-claim child
cannot begin dispatch for its parent's claim.

Strict JavaScript JSON validation, recovery, actor fuel, full lifecycle
history, outcomes, and most provenance remain TypeScript-only.

### 3. What minimal trace is currently most dangerous?

The highest-risk boundary trace remains:

1. reserve an external frontier position;
2. durably record unique owner `DispatchStarted`;
3. let the external system accept the request;
4. crash before recording the outcome;
5. recover with only dispatch evidence.

The correct result is explicit uncertainty, never automatic retry or invented
success. V0A has no real adapter/reboot integration to demonstrate it.

For re-review, the three previously failing minimal traces are equally
important because each must now fail at its intended boundary.

### 4. Which rules changed after the baseline?

ADR 0001 made claim progression owner-bound and unique after fork. ADR 0002
made the runtime/durable domain strict canonical JSON. ADR 0003 removed
caller-configurable fuel and assigned it to trusted runtime policy. The
affected numbered invariants are listed above; the changes are explicit rather
than silently encoded in tests.

### 5. What prevents this gate from being considered complete?

Nothing prevents the repaired **self-gate** from being complete at
`29be2f4fb6999f014fc3e11c0f894abfcd612085`: every required command passed.

V0A-HARDENED still cannot clear its release boundary or resume M1 because the
first independent audit failed and no fresh independent re-review of this
candidate has passed.

## Verdict

**SELF-GATE PASS** for
`29be2f4fb6999f014fc3e11c0f894abfcd612085`.

The three known blockers have direct repairs, ordinary regressions, curated
mutants, bounded counterexample subspaces, and an independent Rust overlap
where applicable. This remains builder evidence, not an independent audit or
global proof.

Development stops here pending adversarial re-review.
