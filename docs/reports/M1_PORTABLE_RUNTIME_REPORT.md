# Milestone report: M1 portable deterministic runtime

Status: SOURCE CANDIDATE READY; clean SELF-GATE pending.

## Human-readable result

The portable Rust runtime now performs the whole M0 story rather than a
frontier-only preview:

1. an external observation becomes a message without changing reality;
2. two isolated worlds execute the same fixed-fuel actor turn;
3. both worlds produce the same semantic intent and execution hash;
4. branch A claims external position 1 while branch B receives
   `FrontierConflict`;
5. dispatch is recorded before a simulated successful outcome;
6. the runtime explains the outcome through claim, capability, actor turn, and
   original observation;
7. a separate actor requesting 11 fuel units with 10 available faults, keeps
   its prior state, and creates zero intents.

The same `world-core` transition implementation is invoked by the console demo
and the browser WebAssembly adapter.

## Commands

```text
npm run demo:rust
npm run demo:web
npm run conformance:m1
npm run determinism:m1
npm run gate:m1:wasm
npm run gate:m1
```

The final command is intentionally required on a clean source commit and writes
`gate-results/M1_PORTABLE_RUNTIME.json`.

## Independent oracle coverage

`conformance/m1-portable.json` is generated from the authoritative TypeScript
projection and consumed independently by Rust tests.

Compared transitions:

- portable create-world projection;
- actor bootstrap with an effect capability;
- append and deliver observation;
- fork with actor/capability isolation;
- committed actor turn producing an effect intent;
- trusted `OutOfFuel` fault;
- winning and stale frontier claims;
- dispatch start;
- terminal effect outcome.

Compared derivations:

- capability, envelope, intent, claim, evidence, and turn identifiers;
- equivalent post-turn execution hashes;
- distinct branch head hashes;
- final execution and head hashes;
- fuel-fault execution and head hashes.

Actor-to-actor send, supervisor notification, operator declarations, and
storage refinement are explicitly outside the implemented Rust overlap. The
report does not describe their absence as agreement.

## Negative evidence

- the browser WASM module must have an empty import list;
- an invalid browser stage returns an invalid-snapshot marker;
- repeated host transcripts and browser snapshots must be identical;
- a stale branch must leave one frontier claim;
- the fixed-fuel fault consumes its envelope but installs no new actor state or
  intent;
- an actor without an effect capability deterministically faults and produces
  no intent;
- post-claim child dispatch authority remains rejected by the existing Rust
  overlap test.

## Architecture impact

No normative claim, numbered invariant, logical transition contract, or
storage assumption changed. The Rust implementation was expanded to implement
the already documented actor, provenance, and external-effect contracts. No
ADR is required.

## Limitations and unresolved risks

- The current actor definition is built into trusted Rust. User-supplied
  WebAssembly actor validation and interpretation belong to M2.
- The Rust overlap intentionally omits actor-to-actor messages and supervisor
  notifications.
- The browser uses a simulated receipt and never calls a real external
  adapter.
- M1 provides no persistence implementation, bootable image, memory isolation,
  or kernel capability mechanism.
- Agreement on the declared fixture is strong implementation evidence, not a
  global formal proof.
- This report is builder-owned and is not an independent audit.

## Verdict

The implementation satisfies the observable M1 exit contract, subject to a
clean exact-commit self-gate. The verdict and source identity will be updated
only after that gate runs.
