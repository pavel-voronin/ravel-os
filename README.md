# Reversible World Machine

An executable specification for a capability-secure deterministic world
machine. Durable computation happens as atomic actor turns; worlds can fork;
external effects cross a monotonically claimed frontier; every internal result
has causal provenance.

The repository contains the hardened v0a builder candidate, the M1 portable
runtime, the M2 sandbox for user-supplied WebAssembly actors, the M3 bootable
RISC-V nucleus, and the M4 capability microkernel slice. The same
no-ambient-authority interpreter runs on the host and nested inside the browser
WebAssembly artifact. A separate freestanding kernel boots on QEMU `virt`,
enforces user/kernel memory isolation, and authorizes synchronous IPC through
task-local capability tables.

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
- a `no_std`-compatible interpreter for user actor WebAssembly;
- fixed module, memory, feature, and fuel limits;
- an explicit binary `TurnContext`/`TurnResult` ABI;
- rejection of unavailable imports before actor execution;
- capability validation after guest evaluation and before accepting a result;
- browser upload and nested execution of an actual user `.wasm` module.
- direct firmware-free RV64 ELF boot on QEMU `virt`;
- UART, machine traps, 4 KiB frame allocation, and Sv39 page tables;
- two U-mode tasks with distinct physical memory behind the same virtual
  layout;
- visible load and store page faults for forbidden kernel access;
- byte-identical repeated boot transcripts and controlled pass/fail shutdown.
- typed frame, address-space, task, endpoint, and IRQ capabilities;
- generation-checked task-local handles;
- non-amplifying attenuation and transfer, deletion, and bounded revocation;
- synchronous endpoint IPC and deterministic cooperative scheduling;
- visible denial when a task copies another task's raw handle.
- a shared `no_std` host/U-mode scalar world runtime;
- capability-delivered observation, atomic turn, supervised fault, fork,
  frontier conflict, reversible intent, and causal explanation.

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

Run the sandbox-specific console demonstration with:

```sh
npm run demo:sandbox
```

Run the bootable RISC-V kernel demonstration with:

```sh
rustup target add riscv64gc-unknown-none-elf
npm run demo:kernel
```

This builds a freestanding release ELF, starts one QEMU virtual machine, shows
the real emulated UART, repeats the M3 memory-isolation checks, and then runs
the M4 authorized/denied endpoint scenario. See
[`docs/KERNEL_BOOT.md`](docs/KERNEL_BOOT.md) for the machine boundary and
[`docs/CAPABILITY_KERNEL.md`](docs/CAPABILITY_KERNEL.md) for the current
authority demonstration.

Run the interactive Rust/WebAssembly demonstration with:

```sh
npm run demo:web
```

The last command builds the real `wasm32-unknown-unknown` module, prints a local
URL, and serves a five-step Russian-language experiment. It visibly delivers
an observation, executes an actor in two forks, gives branch A the only next
external position, rejects branch B, and explains the winning outcome. A
separate M2 laboratory runs bundled sandbox actors and accepts a user `.wasm`
file up to 64 KiB. It visibly demonstrates a successful turn, an explicitly
authorized effect result, capability denial, unavailable-import denial, and
fuel exhaustion without partial state.

Run the complete M2 builder gate from a clean commit with:

```sh
npm run gate:m2
```

Run the complete M3 builder gate from a clean commit with:

```sh
npm run gate:m3
```

Run the complete M4 builder gate from a clean commit with:

```sh
npm run gate:m4
```

Run the complete M5 builder gate from a clean commit with:

```sh
npm run gate:m5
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

## Current boundary and next step

The M1 portable runtime passed its clean builder self-gate at source commit
`7fb3b77893e47c840163d40c091733e1b586170b`. M2 source commit
`0cebdc8622c7aaacc4699ce1be269c165cba6bfb` passed its clean builder self-gate
with user module bytes executing under a deterministic interpreter, no host
imports, and a fixed trusted policy.

M3 now boots without firmware, enters two U-mode tasks, rejects kernel reads
and writes through hardware page faults, and produces a deterministic UART
transcript. Source commit
`c3338e5e7b348cfd1a2bd6050b796729b2485d36` completed its clean builder
self-gate; the exact machine result is recorded by `npm run gate:m3`. The next
implementation milestone, M4, now adds task-local typed capabilities,
synchronous endpoint IPC, deterministic cooperative scheduling, explicit
copied-handle denial, and bounded revocation. Source commit
`e171c2499d48d6cf545c12cf450bf4301fc0894d` completed its clean builder
self-gate; the exact machine result is recorded by `npm run gate:m4`.

The next implementation milestone is M5: run the portable world runtime in
user space above kernel IPC, including mailboxes, atomic actor turns,
supervision, fork, and causal provenance.

That M5 scalar slice now passes its clean self-gate at source commit
`6d8b804cf8794d06daab369e01a4b93bea2a1990`. The next boundary is M6:
virtio-backed persistence, crash recovery, reboot/fork/replay, and a
RealityBroker that keeps irreversible commitment separate from reversible
world computation.
