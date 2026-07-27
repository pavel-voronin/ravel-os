# Invariant coverage

This document maps every V0 invariant to current enforcement, falsification
evidence, and limitations.

The main “bounded” result refers only to two worlds, one external domain, one
shared intent, three possible outcomes, and traces through depth four.
`npm run explore:v0a` also runs four declared focused subspaces:
post-claim fork authorization through depth two, invalid observation ingress
through depth one, trusted-versus-caller fuel policy through depth one, and
clean-versus-polluted prototype semantics for four fixed inputs. Nothing in
this document claims global proof.

M3 adds a distinct bounded hardware check: two RISC-V U-mode tasks receive
private Sv39 mappings, and deliberate kernel reads and writes trap before
access. This does not expand the finite V0 semantic explorer and does not yet
constitute the M4 capability non-amplification proof.

## Summary

| # | Primary enforcement | Direct curated mutant | Bounded explorer | Durability refinement |
| ---: | --- | --- | --- | --- |
| 1 | `apply(step_actor)` commit boundary | Partial fault delta (I12 overlap) | No: setup starts after turn | `step_actor` success |
| 2 | Explicit `TurnContext`, canonical snapshot, own object/array reads | World identity in execution hash; inherited discriminant and array behavior | Dedicated prototype subspace; Proxy regression outside bound | N/A |
| 3 | Clone-then-publish `apply` | Rejected command mutates state | Yes: rejected stale claims | N/A |
| 4 | Capability tables, evaluator checks, invariant validator | Capability right amplification | No capability operations | Snapshot only |
| 5 | World-domain rebinding plus global claim-owner authorization | Shared containers; copied live claim authority | Dedicated post-claim fork subspace | `fork_world` |
| 6 | `deliver_observation` does not touch frontier | Not curated | Setup contains delivery | Not selected |
| 7 | Frontier CAS plus unique claim/dispatch/outcome validators | Duplicate position; copied live claim authority | Claim race and post-claim fork | `claim_effect` |
| 8 | One logical claim transition plus validator | Stale winning world cursor | Yes | `claim_effect` |
| 9 | Checked `position = frontier + 1`; exhaustion rejection; no decrement | Not curated | Yes, through outcomes; maximum edge regression outside bound | Claim/outcome snapshots |
| 10 | Owner-bound unique effect lifecycle validation | Outcome before dispatch; copied live claim authority | Main tree plus post-claim fork | Outcome plus dispatch unit test |
| 11 | No public fault/fuel control; trusted fixed fuel policy | Caller-controlled step fuel | Dedicated fuel-policy subspace | N/A |
| 12 | Fault commit path and `stateBefore` validation | Partial fault delta | No faults | Success only; fault pending |
| 13 | Creator/reachability, unique references, and claim-owner lifecycle validation | Missing delivery edge; copied live claim authority | Main tree plus post-claim fork | Representative and duplicate-root snapshots |
| 14 | Evidence records and explicit uncertainty text | Not curated | Evidence structure only | Outcome snapshot |
| 15 | Deep fork and isolated containers | Shared mutable fork containers | Not an identity check | `fork_world` value state |
| 16 | Explicit inputs plus descriptor-derived snapshots and Proxy rejection | Host-random semantic ID; inherited discriminant and array behavior | Dedicated prototype subspace; Proxy regression outside bound | N/A |
| 17 | Full schemas/invariants, unique references, checksums, hashes, generation bound | Split publication; corrupt/non-JSON/schema-invalid/invariant-invalid roots; generation overflow | Invalid-ingress subspace | Four transitions plus invalid/duplicate candidates and exhaustion |

## 1. Only committed `step_actor` changes durable actor state

- **Enforcement location:** success and fault branches in
  `model/apply.ts`; state is changed only on the cloned candidate and returned
  through `finish`.
- **Positive scenario:** incrementing an actor produces one new state version;
  a fault leaves the original state version installed.
- **Minimal wrong implementation:** install `new_state` before evaluation or
  before the enclosing transition commits.
- **Killing test:** `a deterministic actor fault consumes the message without
  partial state`; the curated `fault-applies-partial-turn-delta` mutant also
  exercises the fault side.
- **Bounded explorer:** not covered; its initial state is after the actor turn.
- **Durability:** successful `step_actor` is run through every generic
  publication crash prefix.
- **Remaining limitation:** no concurrent writer exists in V0A, and faulted
  `step_actor` is not yet a named durability gate case.

## 2. Identical `TurnContext` produces the same result

- **Enforcement location:** `model/actor-machine.ts` receives explicit state,
  message, capabilities, logical time, PRNG seed, fuel, ABI, and configuration.
  It reads semantic object fields as own data properties, semantic arrays
  through own dense index descriptors, and semantic record maps without
  inherited entries. Canonicalization rejects Proxy objects and supplies the
  descriptor-derived snapshot consumed by evaluation; semantic hashing
  excludes world history.
- **Positive scenario:** two forks process the same envelope and obtain equal
  execution hashes; three fresh demo processes produce byte-identical output;
  clean and prototype-polluted evaluation of byte-identical object and array
  contexts produce the same results; Proxy contexts are rejected before traps.
- **Minimal wrong implementation:** include `world_id`, wall time, or
  scheduling history in an actor result or execution hash, or read an inherited
  message discriminant absent from canonical bytes, trust an inherited array
  iterator, or authorize through an inherited array method.
- **Direct regression:** a fuel-changing Proxy `TurnContext` produces one
  stable invalid-input fault without invoking its descriptor trap.
- **Killing test:** `equivalent forks have equal execution hashes and distinct
  histories`; curated `world-identity-pollutes-execution-hash` and
  `prototype-inherited-discriminant`, and
  `array-prototype-controls-semantics`.
- **Bounded explorer:** eight evaluations compare one missing command
  discriminant, one missing actor-message discriminant, one command operand
  array, and one evaluator rights array under clean and polluted prototypes,
  producing four stable result pairs. Other hidden host inputs remain outside
  the finite state.
- **Durability:** N/A; publication does not establish computation determinism.
- **M1 portable evidence:** the independent Rust actor produces the same
  execution and head hashes as the TypeScript projection, and its browser
  module has zero WebAssembly imports.
- **M2 sandbox evidence:** uploaded user actor bytes receive one serialized
  explicit context under a fixed interpreter configuration. Equivalent host
  inputs produce equal complete receipts, and the same interpreter runs
  nested in the browser artifact.
- **Remaining limitation:** host/browser sandbox agreement reuses one Rust
  implementation and is not an independent oracle. The M2 scalar ABI is not
  yet the final rich world-runtime turn context.

## 3. A rejected command leaves semantic state byte-identical

- **Enforcement location:** `apply` clones its input and returns rejection
  without publishing the candidate.
- **Positive scenario:** the stale branch receives `FrontierConflict` while
  the accepted state remains unchanged; counter exhaustion rejections also
  preserve exact input bytes.
- **Minimal wrong implementation:** increment logical time or consume a
  message before returning rejection.
- **Killing test:** curated `rejected-command-mutates-state`; canonical command
  tests and maximum-counter regressions compare rejection values.
- **Bounded explorer:** yes; ten rejected transitions are observed in the
  current bound.
- **Durability:** N/A; rejected commands create no publication plan.
- **Remaining limitation:** equality is checked on serializable model state;
  host-side diagnostics outside `SystemState` are out of scope.

## 4. Capabilities cannot be forged or strengthened

- **Enforcement location:** actor capability views in
  `model/actor-machine.ts`; target-compatible right validation and parent-right
  subset checks in `model/invariants.ts`.
- **Positive scenario:** the demo actor creates an intent only through
  `EffectPort/SubmitIntent`, and provenance records that capability.
- **Minimal wrong implementation:** append an unknown `Admin` right or derive
  rights absent from the parent.
- **Killing test:** curated `capability-amplifies-rights`; the M0 demo asserts
  the recorded right is exactly `SubmitIntent`.
- **M2 sandbox evidence:** the guest may propose an effect, but the sandbox
  accepts it only when the trusted serialized rights bitset grants that
  operation. The same module and message return `CapabilityDenied` without
  the bit, preserving the pre-turn scalar state.
- **M3 isolation evidence:** two user tasks execute behind different Sv39
  roots. The second task's attempted read and write of kernel text produce
  expected hardware page faults, while equal user virtual addresses retain
  distinct physical values.
- **M4 capability evidence:** task-local generation-checked tables bind object
  kind and rights. Direct tests reject copied handles, incompatible object
  rights, attenuation/transfer amplification, stale handles, and undersized
  revocation budgets. The QEMU syscall path authorizes an endpoint sender and
  denies another U-mode task passing the same raw handle value.
- **Bounded explorer:** no capability creation, transfer, attenuation, or
  revocation commands are explored.
- **Durability:** capability tables are included in snapshots, but no
  capability-operation transition is selected.
- **Remaining limitation:** M4 capability management is fixed-capacity and
  kernel-internal; the user ABI currently exposes endpoint send/receive rather
  than general derivation syscalls. Capability transfer inside IPC, reply
  capabilities, lineage reclamation, and concurrent-hart behavior remain
  future work.

## 5. Fork rebinds capabilities to an isolated child authority domain

- **Enforcement location:** `fork_world` deep-clones the world and rewrites
  each capability’s `worldDomain`; dispatch and outcome transitions authorize
  against `ClaimRecord.worldId`.
- **Positive scenario:** branches have equal execution state but distinct
  history/head hashes and authority domains.
- **Minimal wrong implementation:** leave a child capability bound to the
  parent, share a mutable map, or let a post-claim child advance the parent's
  `Reserved` intent.
- **Killing test:** `forked worlds do not share mutable actor containers`;
  curated `fork-shares-mutable-containers` and
  `fork-reuses-live-claim-authority`; Rust checks both sibling isolation and
  post-claim dispatch authorization.
- **Bounded explorer:** the main configuration begins after a fork; a separate
  depth-two subspace forks after reservation and after dispatch, then offers
  owner and child lifecycle commands.
- **Durability:** `fork_world` is checked at every publication prefix.
- **Remaining limitation:** copied claimed status remains visible but inert;
  user-facing tools must not present that status as authority. Identity
  isolation is still a host-memory property.

## 6. Delivering an observation does not advance an external frontier

- **Enforcement location:** `deliver_observation` writes envelope/mailbox and
  history only.
- **Positive scenario:** delivery leaves both domain frontier and world cursor
  at zero.
- **Minimal wrong implementation:** treat incoming observation as an outgoing
  commitment and increment the frontier.
- **Killing test:** `an observation can be delivered without advancing the
  external frontier`.
- **Bounded explorer:** the setup contains a completed delivery, but delivery
  is not one of the explored commands.
- **Durability:** delivery is not a selected V0A refinement transition.
- **Remaining limitation:** one observation and one external domain are used.

## 7. Each domain/frontier position has at most one claim

- **Enforcement location:** `claim_effect` compare-and-swap checks and the
  unique `(domain, position)` structural validator.
- **Positive scenario:** branch A claims position one; branch B is rejected.
- **Minimal wrong implementation:** check only each world’s local cursor and
  let two branches reserve position one.
- **Killing test:** curated `duplicate-frontier-position` and
  `fork-reuses-live-claim-authority`; semantic and Rust frontier-race and
  post-claim-fork tests.
- **Bounded explorer:** both initial claim winners and stale competitors are
  enumerated; a focused subspace rejects child dispatch and outcomes.
- **Durability:** `claim_effect` uses one `SystemHead` publication.
- **Remaining limitation:** V0A serializes transitions in one process; true
  concurrent storage contenders are represented by interleavings, not threads.

## 8. A claim advances domain and winning world together

- **Enforcement location:** one logical `claim_effect` transition and the
  validator requiring the winning world cursor to include its claim.
- **Positive scenario:** accepted branch and domain both move from zero to one.
- **Minimal wrong implementation:** publish domain frontier one while leaving
  the winning world cursor zero.
- **Killing test:** curated `claim-leaves-world-cursor-stale`.
- **Bounded explorer:** yes.
- **Durability:** all crash prefixes recover exact before or exact after for
  `claim_effect`.
- **Remaining limitation:** the physical model stores a whole-system snapshot;
  later decomposed roots must re-prove the same refinement.

## 9. Frontier positions never decrease or become reusable

- **Enforcement location:** claims allocate checked `expected + 1`; maximum
  safe frontier returns `FrontierExhausted`; no transition decrements a
  frontier or deletes a claim.
- **Positive scenario:** all success/failure/ambiguous outcome branches retain
  position one.
- **Minimal wrong implementation:** reset the frontier after failure or
  cancellation and permit an ABA claim.
- **Killing test:** bounded exploration plus unique-claim structural
  validation would expose a reused position, but there is no dedicated curated
  rollback mutant yet. A direct maximum-frontier regression covers exhaustion.
- **Bounded explorer:** yes, through all three outcomes at depth four.
- **Durability:** claim and outcome representative transitions are checked.
- **Remaining limitation:** cancellation and compensation transitions do not
  yet exist, so their monotonic behavior is not tested.

## 10. A real adapter is never called before durable `DispatchStarted`

- **Enforcement location:** claim-owner transition preconditions, unique
  lifecycle history/evidence validators, and storage contract forbidding
  adapter calls before durable head publication.
- **Positive scenario:** M0 records `DispatchStarted` before its simulated
  receipt.
- **Minimal wrong implementation:** move a Reserved intent directly to
  Succeeded or call the adapter before flushing the dispatch head.
- **Killing test:** `effect outcome cannot be recorded before durable dispatch
  semantics begin`, `a fork cannot dispatch or resolve another world's
  reserved claim`; curated `outcome-before-dispatch-started` and
  `fork-reuses-live-claim-authority`.
- **Bounded explorer:** the main tree offers outcomes after dispatch; a
  focused subspace offers dispatch/outcome to a post-claim child and observes
  owner-mismatch rejection.
- **Durability:** outcome is a selected gate case; `DispatchStarted` also has a
  dedicated unit refinement test.
- **Remaining limitation:** V0A has no real adapter, so physical call ordering
  is a storage-model contract rather than observed device behavior.

## 11. An external caller cannot choose an actor fault

- **Enforcement location:** `step_actor` invokes the evaluator with
  `V0_ACTOR_TURN_FUEL`; there is no public fault transition or command fuel
  field. An injected field is explicitly rejected.
- **Positive scenario:** `burn` with insufficient fuel deterministically
  produces `OutOfFuel` under trusted policy, while one increment commits.
- **Minimal wrong implementation:** expose `commit_actor_fault(reason)` or
  forward `step_actor(..., fuel: 0)` into evaluation.
- **Killing test:** `unknown commands cannot inject a caller-selected actor
  fault`, `a caller cannot override the durable actor fuel policy`, and curated
  `caller-controls-step-fuel`.
- **M1 portable evidence:** the Rust API exposes no per-turn fuel operand; the
  shared fixture and browser module both report `OutOfFuel(required=11,
  available=10)` under the fixed runtime constant.
- **M2 sandbox evidence:** the public `TurnInput` has no fuel field. The
  interpreter writes fixed `M2_TURN_FUEL` into the serialized context, and an
  endless uploaded module consumes that bound and returns deterministic
  `OutOfFuel`.
- **Bounded explorer:** a depth-one subspace offers the normal turn and a
  caller fuel override from the same pre-state; the override is rejected.
- **Durability:** N/A in the current gate.
- **Remaining limitation:** the fixed budget and ABI version remain trusted
  runtime policy. Per-module policy attenuation and scheduling above a real
  kernel do not yet exist.

## 12. Fault consumes its envelope and applies no partial delta

- **Enforcement location:** fault branch in `apply`; `stateBefore` provenance
  and fault-state equality validator.
- **Positive scenario:** faulted actor has empty inbox, one dead letter, the
  original state version, and no effect intent.
- **Minimal wrong implementation:** install a proposed state or effect, then
  record the fault.
- **Killing test:** curated `fault-applies-partial-turn-delta`; deterministic
  actor fault semantic test.
- **M1 portable evidence:** the Rust/TS shared fuel fixture compares the
  unchanged state content, empty inbox, one dead letter, zero intents,
  logical-time advance, execution hash, and world-head hash.
- **Bounded explorer:** no fault path.
- **Durability:** successful actor turn is refined; a faulted turn is not yet a
  named durability gate case.
- **Remaining limitation:** partial outgoing messages are structurally absent
  in the current actor, but a multi-output fault mutant is not present.

## 13. Every durable entity has a recorded origin

- **Enforcement location:** invariant traversal of histories, envelopes,
  observations, state versions, capabilities, intents, claims, owner-bound
  dispatch records, unique outcome evidence, unique reference sequences, and
  non-self state lineage.
- **Positive scenario:** `explainIntent` traces receipt → claim → capability →
  actor turn → envelope → observation.
- **Minimal wrong implementation:** delete the observation or delivery record
  while retaining the envelope, or record dispatch under a non-owner world.
- **Killing test:** curated
  `provenance-drops-observation-delivery-edge` and
  `fork-reuses-live-claim-authority`; M0 explanation, post-claim-fork, and
  duplicate-reference storage tests.
- **Bounded explorer:** every reachable state is structurally validated,
  including the focused post-claim-fork subspace.
- **Durability:** representative whole-state snapshots preserve provenance,
  but no field-by-field torn provenance mutant exists.
- **Remaining limitation:** provenance is turn/object level, not byte-level
  information-flow tracking.

## 14. Provenance ends at evidence or an explicit unknown boundary

- **Enforcement location:** `ExternalEvidence` types and
  `IntentExplanation.uncertaintyBoundary`.
- **Positive scenario:** demo labels the simulated receipt as recorded evidence
  and explicitly rejects omniscient external knowledge.
- **Minimal wrong implementation:** report “the external action definitely
  happened” without receipt, query, or operator declaration.
- **Killing test:** M0 demo test checks the uncertainty-boundary wording and
  evidence detail.
- **Bounded explorer:** outcome evidence structure is validated; truth of
  external facts is not.
- **Durability:** outcome evidence participates in exact snapshot refinement.
- **Remaining limitation:** no automated system can prove an operator
  declaration or remote system statement true.

## 15. Forks share immutable values but no mutable container identity

- **Enforcement location:** `structuredClone` in TypeScript and owned clones in
  Rust.
- **Positive scenario:** mutating branch A actor state leaves branch B
  unchanged.
- **Minimal wrong implementation:** shallow-copy actor/mailbox/capability maps.
- **Killing test:** curated `fork-shares-mutable-containers`; TypeScript and
  Rust sibling-isolation tests.
- **Bounded explorer:** state values are checked, but reference identity is not
  part of serialized exploration.
- **Durability:** fork values refine correctly; host object identity is N/A
  after serialization.
- **Remaining limitation:** future zero-copy immutable sharing will need a
  separate proof that mutable heads remain isolated.

## 16. Evaluation receives no ambient host authority

- **Enforcement location:** V0A passes explicit context fields and semantic ID
  inputs. Descriptor-derived snapshots, Proxy rejection, own-field,
  own-record-map, and descriptor/index array access prevent caller objects from
  supplying hidden semantic values. The M1 Rust core is `no_std` compatible,
  and the browser artifact exposes zero WebAssembly imports.
- **Positive scenario:** three fresh processes produce identical IDs, hashes,
  and trace; prototype pollution leaves the four declared adversarial inputs
  unchanged, and Proxy descriptor traps are not invoked.
- **Minimal wrong implementation:** incorporate host UUID, time, environment,
  random bytes, or an inherited property.
- **Killing test:** curated `semantic-id-uses-host-nondeterminism` and
  `prototype-inherited-discriminant` plus
  `array-prototype-controls-semantics`; three-run deterministic gate.
- **M1 portable evidence:** three host processes produce a byte-identical
  complete transcript; repeated browser snapshots are identical; automated
  inspection requires the WASM import list to be empty.
- **M2 sandbox evidence:** the outer browser artifact still has zero imports,
  and every user actor declaring any import is rejected before instantiation.
  Floating point and non-required WebAssembly proposals are disabled; module,
  memory, and fuel are bounded.
- **M3 kernel evidence:** the boot nucleus accepts only QEMU-provided hart and
  device-tree registers, ignores the device tree semantically, and uses no
  clock, entropy, filesystem, network, environment, or firmware service as a
  task input. UART and the test finisher are one-way demonstration boundaries.
- **Bounded explorer:** the declared prototype subspace is covered; other
  hidden host calls are outside the finite state.
- **Durability:** N/A.
- **Remaining limitation:** M2 proves absence of declared host imports and
  deterministic interpreter policy for the bounded ABI. M3 has only fixed
  built-in user programs; future uploaded userland actors, device drivers, and
  RealityBroker adapters must preserve the same boundary.

## 17. Recovery exposes exact logical before or after

- **Enforcement location:** strict runtime JSON and exact `SystemState`,
  `SystemRootRecord`, and `SystemHead` schemas; full pre-publication and
  recovery invariant validation; immutable records; flushed candidate root;
  double-slot checksum; content-hash verification; and recovery selection.
- **Positive scenario:** every publication prefix for four representative
  transitions recovers one of the two exact logical states. Malformed heads,
  schema-invalid roots, and invariant-invalid roots fall back to the lower
  valid head. Duplicate-reference roots also fall back, while invalid
  publication and exhausted generation are rejected before a plan exists.
- **Minimal wrong implementation:** publish domain and world roots separately,
  accept a torn or malformed head, trust corrupt content, serialize `NaN` as
  `null`, treat `{}` as a state, publish a frontier with no claim, or increment
  the maximum safe generation into an invalid head, or recover a repeated
  envelope identifier.
- **Killing test:** curated `split-world-domain-publication`,
  `recovery-accepts-corrupt-root`, `canonicalizer-coerces-non-json`,
  `recovery-accepts-schema-invalid-root`, and
  `publication-accepts-invariant-invalid-root` plus
  `publication-overflows-head-generation`; durability, runtime-schema, and
  strict JSON-domain tests.
- **Direct regression:** higher-generation duplicate inbox/history/capability
  roots and self-referential state lineage are rejected without normalization.
- **Bounded explorer:** a representative ingress subspace rejects `NaN`,
  infinity, `undefined`, and a sparse array. Storage microsteps use a separate
  refinement machine.
- **Durability:** `step_actor`, `fork_world`, `claim_effect`, and
  `record_effect_outcome`, five crash positions each; torn, malformed, corrupt,
  schema-invalid, and invariant-invalid candidates plus rejected invalid
  publication, duplicate-root fallback, and rejected generation exhaustion
  before planning.
- **Remaining limitation:** storage uses whole-system snapshot records and an
  abstract atomic head slot. Canonical content hashes do not encode object
  alias identity. Filesystem, block-device flush, and power-loss behavior are
  not yet hardware-tested.
