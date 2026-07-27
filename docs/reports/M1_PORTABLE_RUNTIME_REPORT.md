# Milestone report: M1 portable deterministic runtime

Status: SELF-GATE PASS.

## Identity

- Tested source commit: `7fb3b77893e47c840163d40c091733e1b586170b`
- Date and timezone: 2026-07-27, Asia/Makassar
- Builder: primary development agent
- Independent audit: not performed
- Machine result: `gate-results/M1_PORTABLE_RUNTIME.json`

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

The final command ran on the clean source commit above and wrote
`gate-results/M1_PORTABLE_RUNTIME.json`.

## Commands and results

| Command | Result |
| --- | --- |
| `npm ci` | PASS |
| `npm run verify` | PASS: 46 Node/TypeScript checks and 13 Rust checks |
| `npm run conformance:m1` | PASS: 9 transitions and 8 derivation classes declared |
| `npm run determinism:m1` | PASS: 3 byte-identical host transcripts |
| `npm run gate:m1:wasm` | PASS: 4 artifact checks and 4 Rust ABI checks |
| `npm run demo:rust` | PASS: complete guided transcript and fuel denial |
| `npm run gate:v0a` | PASS after M1 evidence commit: all inherited V0A checks |

The post-M1 V0A regression self-gate tested commit
`558f7ab8ed6163ae724e048db62b408eccd22dcf`. That commit differs from the M1
source candidate only by M1 evidence and status documentation. This additional
builder check does not relabel the deferred independent V0A audit result.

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
- The browser reconstructs each requested cumulative stage from explicit
  deterministic inputs; it is not a persistent runtime session.
- This report is builder-owned and is not an independent audit.

## Required adversarial questions

1. An incorrect implementation outside the one shared guided fixture could
   still pass; broader generated traces remain future evidence.
2. The independent oracle checks only the transitions and derivations listed
   above.
3. The most dangerous current trace is a post-claim fork attempting to reuse
   dispatch authority; the inherited V0A Rust test still rejects it.
4. No normative rule changed during M1.
5. M1 does not imply sandboxed user code, persistence, or a bootable kernel.

## Verdict

`SELF-GATE PASS`. The exact clean source candidate satisfies the observable M1
exit contract: overlapping transitions and hashes agree, host and browser
execute the same portable core, actor fuel is fixed and state-preserving on
fault, ambient WASM imports are absent, and the complete guided Rust demo is
human-readable. This is not an independent audit and no global proof is
claimed.
