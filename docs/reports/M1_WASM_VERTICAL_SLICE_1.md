# M1 vertical slice 1: portable frontier demo

Status: IMPLEMENTED AND BUILDER-VERIFIED; M1 remains IN PROGRESS.

## Human-readable result

One command opens a browser experiment that does not require kernel,
WebAssembly, or assembly knowledge:

1. one reversible world records an intention to send one payment;
2. the world forks into two isolated possible futures;
3. branch A atomically receives external position 1;
4. branch B tries to use its stale position 0 and is visibly rejected;
5. the display remains at one external claim.

The page receives these facts from a real Rust module compiled for
`wasm32-unknown-unknown`. JavaScript controls presentation and explicit user
navigation only; it does not implement the frontier transition.

## Reproduce

```text
npm run demo:web
```

The command builds `world-wasm`, starts a loopback-only static server on an
available port, and prints the URL to open. No generated WebAssembly artifact
is committed.

## Implemented boundary

- `world-core` remains the portable transition implementation.
- `world-wasm` reconstructs four cumulative scenario stages using
  `world-core`.
- the browser ABI returns a compact numeric snapshot and a deterministic claim
  fingerprint;
- an invalid stage returns an explicit invalid-snapshot marker;
- the browser module has zero WebAssembly imports;
- the claim fingerprint agrees with the shared V0A TS↔Rust fixture;
- replaying a stage produces the same encoded result.

The numeric snapshot is an explicitly versioned browser ABI. It is not a
durable state format and does not redefine any normative model type.

## Automated evidence

`tests/wasm-demo.test.ts` builds and instantiates the actual browser artifact.
It checks:

- all four positive scenario snapshots;
- the negative stale-branch result;
- rejection of an invalid stage;
- replay stability;
- absence of ambient WebAssembly imports;
- agreement with the shared deterministic claim identifier.

The ordinary Rust workspace tests independently check fork isolation,
single-frontier claiming, and post-claim ownership.

## Manual browser verification

The builder loaded the loopback demo, followed the four buttons in order, and
observed:

- `Rust/WASM готов` with ABI version 1;
- two pending isolated branches after the fork;
- branch A and external reality both advancing to position 1;
- branch B retaining position 0 and receiving `FrontierConflict`;
- exactly one accepted claim after the rejection;
- no browser console errors;
- no horizontal overflow at a 390-pixel viewport.

This is builder verification, not an independent audit.

## Architecture impact

No normative claim, numbered invariant, transition, or storage assumption
changed. No ADR is required. The new crate is a delivery adapter around the
existing independent Rust subset.

## Honest limitations

- M1 is not complete.
- The Rust subset does not yet implement the complete actor-turn and provenance
  contract.
- The browser currently demonstrates fork and frontier safety, not a sandboxed
  user-supplied WebAssembly actor.
- No real external adapter, payment, persistence, or recovery is invoked.
- No bootable image or hardware isolation exists yet.
- Agreement is established only for the covered identifier and frontier
  scenario, not every TypeScript transition.

## Next slice

Add deterministic fuel-bounded actor execution to the portable Rust core,
serialize a stable turn transcript, and require the host and browser targets to
produce the same transcript and state hash.
