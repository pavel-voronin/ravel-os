# Reversible World Machine

An executable specification for a capability-secure deterministic world
machine. Durable computation happens as atomic actor turns; worlds can fork;
external effects cross a monotonically claimed frontier; every internal result
has causal provenance.

The repository contains the hardened v0a builder candidate plus the first M1
vertical slice: the independent Rust core now runs in a host process and as a
browser WebAssembly module. It is intentionally not a kernel yet.

## Current scope

- deterministic semantic and history identities;
- atomic successful and faulted actor turns;
- immutable forked worlds with isolated authority domains;
- external observations delivered independently into worlds;
- compare-and-swap effect claims;
- `Reserved -> DispatchStarted -> outcome` effect lifecycle;
- execution, history, and world-head hashes;
- one atomic `SystemHead` over worlds and external commitments;
- bounded semantic exploration and crash-prefix refinement tests.
- an independent `no_std`-compatible Rust core for fork and frontier claims;
- a browser-loaded Rust/WebAssembly scenario with no ambient imports.

The normative design is in [`docs/`](docs/). In particular,
[`docs/INVARIANTS.md`](docs/INVARIANTS.md) defines the properties checked by
the model, and [`docs/STORAGE_MODEL.md`](docs/STORAGE_MODEL.md) states the
durability assumptions. [`docs/ROADMAP.md`](docs/ROADMAP.md) defines the
demonstration-driven path from this model to a portable Rust runtime,
WebAssembly actors, and a bootable RISC-V kernel.

## Verify

Requires Node.js 24 or newer.

```sh
npm install
npm run verify
```

`verify` performs strict TypeScript checking and runs the semantic, bounded
exploration, and durability refinement suites.

Run the complete TypeScript guided demonstration with:

```sh
npm run demo
```

Run the portable Rust console preview with:

```sh
npm run demo:rust
```

Run the interactive Rust/WebAssembly demonstration with:

```sh
npm run demo:web
```

The last command builds the real `wasm32-unknown-unknown` module, prints a local
URL, and serves a four-step Russian-language experiment. It visibly forks one
intent into two worlds, gives branch A the only next external position, and
shows branch B being rejected without creating a second claim.

Run the hardened V0A checks from a clean commit with:

```sh
npm run gate:v0a
```

The command performs a clean dependency install, deterministic replay,
ordinary tests, TS↔Rust conformance, bounded exploration, curated mutations,
and storage refinement. It writes
`gate-results/V0A_HARDENED.json`. This is a self-gate, not an independent
audit.

## Next boundary

M1 is in progress, not complete. The next slice expands the portable core from
fork/frontier agreement to deterministic actor turns, shared transition
fixtures, fuel-bounded faults, and a complete host↔WebAssembly transcript.
Kernel work begins only after the portable enforcement model is stable.
