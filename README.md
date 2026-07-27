# Reversible World Machine

An executable specification for a capability-secure deterministic world
machine. Durable computation happens as atomic actor turns; worlds can fork;
external effects cross a monotonically claimed frontier; every internal result
has causal provenance.

The repository contains the hardened v0a builder candidate plus the M1 portable
runtime candidate: the independent Rust core now runs the complete guided
scenario in a host process and as a browser WebAssembly module. It is
intentionally not a kernel yet.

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
- deterministic fixed-fuel actor turns and state-preserving faults in Rust;
- TS↔Rust agreement for the portable transition subset, execution hashes, and
  world-head hashes;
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
URL, and serves a five-step Russian-language experiment. It visibly delivers
an observation, executes an actor in two forks, gives branch A the only next
external position, rejects branch B, and explains the winning outcome. A
separate visible negative check shows an over-budget actor faulting without
changing state or producing an external intent.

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

The M1 portable runtime passed its clean builder self-gate at source commit
`7fb3b77893e47c840163d40c091733e1b586170b`. The next implementation
milestone is a sandbox for user-supplied WebAssembly actors: imports are denied
by construction, fuel is enforced by the interpreter/runtime, and replay must
preserve the same state hashes. Bootable RISC-V work follows that enforcement
milestone.
