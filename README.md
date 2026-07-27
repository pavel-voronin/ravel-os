# Reversible World Machine

An executable specification for a capability-secure deterministic world
machine. Durable computation happens as atomic actor turns; worlds can fork;
external effects cross a monotonically claimed frontier; every internal result
has causal provenance.

The repository currently contains v0a: a trusted semantic model and a separate
durability refinement model. It is intentionally not a kernel yet.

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

Run the guided demonstration with:

```sh
npm run demo
```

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

The next milestone is v0b: execute actor definitions inside a deterministic
sandbox with fuel metering and no ambient access to the host clock,
filesystem, network, entropy, environment, or arbitrary callbacks. Kernel
work begins only after that enforcement model is stable.
