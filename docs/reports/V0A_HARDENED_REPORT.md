# Milestone report: V0A-HARDENED

> Historical report for candidate `e0aa438`. Independent adversarial audit 1
> subsequently returned **FAIL** with three blockers. This report is not
> current clearance; see `V0A_ADVERSARIAL_AUDIT_1.md`. It will be replaced
> only after a new clean candidate completes the repaired self-gate.

Status: **SELF-GATE PASS**

## Identity

- Tested commit: `e0aa4389b06a8fd2e9328a8ed7b19c7267d22119`
- Baseline: annotated tag `v0a-baseline` at
  `d9d3e55a9d37d8176f8b6aac5ecbba095f600450`
- Date and timezone: 2026-07-27, Asia/Makassar
- Builder: primary Codex development thread
- Independent audit: **Not performed**
- Machine result: `gate-results/V0A_HARDENED.json`

The gate runner verified that the tested commit was clean before running. No
dirty-tree override was used.

## Human-readable result

The demonstration starts with one reversible world receiving a request. It
forks that world into two independent branches. Both branches perform the same
deterministic computation and therefore propose the same meaningful external
intent, while retaining different histories.

Only one branch is then allowed to reserve the next position on the shared
external commitment line. The other branch still expects the old position and
is rejected without changing state. The winning branch durably records that
dispatch has started before a simulated external result is recorded. Finally,
the system explains the result by following its provenance back through the
claim, capability, actor turn, delivered message, and original observation.

At a popular level, this demonstrates the central V0A idea: hypothetical
computations may branch freely, but two branches cannot both spend the same
piece of external reality.

The receipt is simulated. V0A contains neither a real external adapter nor a
hardware kernel.

## Commands and results

The following commands were orchestrated by `npm run gate:v0a` at the tested
commit:

| Command | Exit | Result artifact or summary |
| --- | ---: | --- |
| `npm ci` | 0 | Reinstalled the locked dependency set; zero reported vulnerabilities |
| `npm run demo:v0a --silent` | 0 | Fork-equivalence, unique claim, stale-branch rejection, dispatch ordering, and provenance were visible |
| `npm run determinism:v0a` | 0 | Three fresh processes produced byte-identical machine projections and human transcripts |
| `npm run verify` | 0 | TypeScript check and 18 tests passed; 5 Rust tests passed; `world-core` passed `wasm32-wasip1` checking |
| `npm run conformance:v0a` | 0 | 2 TypeScript and 2 filtered Rust overlap tests passed |
| `npm run explore:v0a` | 0 | No invariant violation within the declared finite bound |
| `npm run mutation:v0a` | 0 | 12 of 12 curated architecture mutants were killed |
| `npm run refinement:v0a` | 0 | Four transitions recovered as exact before/after at every modeled crash prefix |
| `npm run gate:v0a` | 0 | Wrote the machine-readable `SELF-GATE PASS` result |

Tool versions recorded by the gate were Node.js 24.14.1, npm 11.11.0, and
Rust 1.96.0.

The determinism check compared 4 semantic IDs, 4 state hashes, and 5 trace
steps across three separate processes. It found both the machine projection
and human demo transcript byte-identical.

## Bounded exploration

- Configuration: 2 worlds, 1 external domain, 1 shared intent, 3 possible
  outcomes
- Maximum depth: 4
- Reachable states: 11
- Explored transitions: 20
- Rejected transitions: 10
- Deduplicated states: 0
- Invariant violations: 0
- Scope statement: all states of this finite configuration through depth 4
  were explored. This is not a global proof.

The explorer begins after world creation, observation delivery, actor
execution, and forking. It explores the finite claim/dispatch/outcome race; it
does not explore every V0A transition.

## Curated mutations

| Mutant | Broken rule | Killing test/check | Result |
| --- | --- | --- | --- |
| `duplicate-frontier-position` | I7: two branches reserve one frontier position | Duplicate-claim structural invariant | KILLED |
| `claim-leaves-world-cursor-stale` | I8: domain advances without the winner | Winning-world claim incorporation invariant | KILLED |
| `fault-applies-partial-turn-delta` | I12: a fault installs new actor state | Fault `stateBefore` equality invariant | KILLED |
| `outcome-before-dispatch-started` | I10: an outcome precedes durable dispatch | Dispatch/outcome lifecycle history invariant | KILLED |
| `world-identity-pollutes-execution-hash` | I2: history identity changes computation | Equivalent-fork execution hash comparison | KILLED |
| `provenance-drops-observation-delivery-edge` | I13: a durable envelope has no recorded origin | Observation reachability invariant | KILLED |
| `split-world-domain-publication` | I17: world and external domain recover as a hybrid | Durability refinement and claim structure | KILLED |
| `recovery-accepts-corrupt-root` | I17: recovery trusts corrupt root content | Recovery content-hash verification | KILLED |
| `semantic-id-uses-host-nondeterminism` | I16: a host UUID enters semantic identity | Same-input semantic-ID comparison | KILLED |
| `fork-shares-mutable-containers` | I15: siblings share mutable actor storage | Container identity and sibling-isolation test | KILLED |
| `capability-amplifies-rights` | I4: capability gains an unknown right | Target-compatible and parent-subset validation | KILLED |
| `rejected-command-mutates-state` | I3: rejection changes logical state | Rejected-command state-hash comparison | KILLED |

All 17 numbered invariants have an explicit coverage and limitation entry in
`docs/INVARIANT_COVERAGE.md`. A mapped entry is not equivalent to an
independent proof: several invariants remain supported only by TypeScript
checks, representative scenarios, or stated conventions.

## Independent oracle coverage

The Rust implementation is independent code, not a second TypeScript model.
The shared fixture compares the following deterministic derivations:

- external-delivery semantic ID;
- actor-output intent semantic ID;
- frontier-claim semantic ID.

It also compares these transitions or behavioral properties:

- `fork_world` ownership isolation;
- the winning `claim_effect`;
- rejection of the stale competing `claim_effect`.

The following remain TypeScript-only:

- complete `create_world` history;
- `create_actor` and bootstrap capability;
- `append_observation`;
- complete `deliver_observation` envelope and provenance;
- successful and faulted `step_actor`;
- `mark_dispatch_started`;
- `record_effect_outcome`;
- `declare_external_evidence`;
- execution, history, and world-head projections;
- storage publication and recovery.

The conformance result therefore establishes agreement only over the listed
overlap, not equivalence of the full runtimes.

## Durability refinement

| Transition | Crash prefixes | Allowed recoveries | Result |
| --- | ---: | --- | --- |
| `step_actor` | 5 | Exact logical before or exact logical after | PASS |
| `fork_world` | 5 | Exact logical before or exact logical after | PASS |
| `claim_effect` | 5 | Exact logical before or exact logical after | PASS |
| `record_effect_outcome` | 5 | Exact logical before or exact logical after | PASS |

A torn head and a valid-looking head pointing to corrupt root content were
both rejected.

This is a refinement check over an abstract immutable whole-system root and an
atomic checksummed head slot. It is not a power-loss test of a real filesystem
or block device.

## Architecture changes since baseline

No non-negotiable claim or numbered invariant changed after `v0a-baseline`;
therefore no ADR was required.

The hardening work:

- made the project charter, acceptance rules, release gates, and evidence
  hierarchy explicit;
- added the first portable Rust overlap for semantic IDs, fork isolation, and
  frontier claims;
- strengthened enforcement for winning-world claim incorporation, capability
  right compatibility and attenuation, fault `stateBefore`, committed intent
  creators, dispatch/outcome history, rejected unknown commands, and forked
  container isolation;
- added deterministic replay, bounded exploration, mutation, conformance, and
  durability-refinement gates.

These changes implement and test the existing normative contract. They do not
silently redefine it.

## Limitations and unresolved risks

- The actor evaluator is trusted TypeScript, not a capability-enforcing
  fuel-bounded sandbox. Ambient host authority is excluded by convention, not
  by security isolation.
- Exploration is exhaustive only for the printed finite claim race through
  depth four. Creation, delivery, forking, actor success/fault, capability
  operations, and storage microsteps are outside that state graph.
- Rust agreement covers three semantic derivations and a narrow
  fork/frontier overlap. Most runtime transitions have no independent oracle.
- The durability model assumes immutable whole-system roots and an abstract
  atomic head slot. Real flush, concurrency, filesystem, block-device, and
  power-loss behavior remain untested.
- A faulted actor turn is not a named durability-gate case, and there is no
  multi-output partial-fault mutant.
- Cancellation and compensation transitions do not exist, so monotonic
  frontier behavior under those future operations is untested.
- No real adapter checks the physical ordering between durable
  `DispatchStarted` and an external call.
- No WebAssembly actor, browser runtime, QEMU image, or bootable kernel
  participates in this gate.
- The curated mutation set demonstrates sensitivity to 12 selected mistakes;
  it cannot show that every plausible implementation error is detected.

## Required adversarial questions

### 1. What incorrect implementation could the tests still miss?

A particularly important missed implementation could call a real adapter after
an in-memory `DispatchStarted` change but before the corresponding durable head
is flushed. The current simulated adapter and abstract storage tests can each
pass while that integration ordering is wrong. Other blind spots include host
nondeterminism that happens to remain stable during three runs, partial
multi-output behavior on an actor fault, and races that require actual
concurrent storage writers.

### 2. What is checked by an independent oracle?

Independent Rust code checks three semantic IDs, forked ownership isolation,
one winning frontier claim, and rejection of its stale competitor. All other
listed transitions are checked only by the TypeScript implementation and its
test machinery.

### 3. What minimal trace is currently most dangerous?

The most dangerous boundary trace is:

1. reserve an external frontier position;
2. durably begin dispatch;
3. let the external system accept the request;
4. crash before recording its outcome;
5. recover with only `DispatchStarted` as evidence.

The correct result is explicit uncertainty, not an automatic retry and not a
false claim of success. V0A models the lifecycle vocabulary but has no real
adapter/reboot integration capable of demonstrating that behavior.

### 4. Which rules changed after the baseline?

No normative claim or numbered invariant changed. Enforcement, validation,
governance, portable overlap, and falsification evidence were added or
strengthened. Consequently there is no V0A architecture ADR.

### 5. What prevents this gate from being considered complete?

Nothing prevents the **self-gate** from being complete at the exact tested
commit: every required command passed and the evidence was recorded. However,
V0A-HARDENED is not cleared for M1 continuation until a fresh independent
adversarial review has attempted falsification and left no unresolved blocker.

## Verdict

**SELF-GATE PASS** for
`e0aa4389b06a8fd2e9328a8ed7b19c7267d22119`.

The result is reproducible, machine-recorded, mutation-sensitive, boundedly
explored, partially cross-checked by independent Rust code, and explicit about
its storage assumptions and gaps. It is not an independent audit, a full
formal proof, a portable runtime release, or evidence of a bootable kernel.

Development stops at this gate pending adversarial review.
