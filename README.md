# Ravel OS

<p align="center">
  <img src="./assets/readme/ravel-hero.svg" width="100%" alt="Ravel OS: two equivalent worlds compute the same state, but only one crosses the durable commitment frontier">
</p>

<p align="center">
  <strong>Fork, replay, and inspect deterministic worlds. Cross into reality only through an explicit durable commit.</strong>
</p>

<p align="center">
  <a href="#see-one-world-fork">Run the demo</a> ·
  <a href="#one-thesis-four-execution-surfaces">Architecture</a> ·
  <a href="./docs/CLAIM_EVIDENCE.md">Evidence</a> ·
  <a href="./LICENSE">MIT License</a>
</p>

Ravel OS is an educational operating-system experiment built around one strict
boundary: computation may be deterministic, reversible, forked, and replayed;
an irreversible external action must first cross a separate durable,
monotonic commitment frontier.

It is not Linux, DOS, POSIX, or a hosted program dressed up as a kernel. The
repository includes executable semantics, independent Rust implementations,
a browser laboratory, a freestanding RISC-V kernel, and a flashable x86_64
image.

## See one world fork

The shortest path to the core idea needs only **Node.js 24+**:

```sh
npm ci
npm run demo
```

The executable TypeScript model receives one observation, forks the world, and
lets both branches compute independently:

```text
✓ Equivalent computation: YES
✓ Branch A claim: ACCEPTED
✓ Branch B claim: REJECTED (FrontierConflict)
✓ External frontier advanced from 0 to 1
```

Both branches reach equivalent computational state. Only the branch that owns
the next frontier position may progress the external effect. The stale branch
is rejected instead of duplicating it, and the winning result retains a causal
explanation back to its observation and capability.

## What makes it different

- **Reversible by default.** Deterministic turns can be replayed, inspected,
  and forked without consulting host time, entropy, environment, filesystem,
  or network.
- **Authority follows the world.** Forking copies visible state but rebinds
  capabilities; it never duplicates authority over an existing external
  claim.
- **Reality has a gate.** External code cannot run until the claim owner has
  durably published the unique `DispatchStarted` marker.
- **Uncertainty stays visible.** An ambiguous adapter result is recorded and
  recovered as ambiguity. Ravel does not hide it behind an exactly-once claim
  or a silent retry.
- **Crashes choose a whole world.** Within the declared storage model,
  publication recovery exposes the exact logical state before or after the
  commit, never a hybrid of both.

## One thesis, four execution surfaces

```text
Authoritative TypeScript model
  transitions · invariants · bounded exploration · storage refinement
                         │ shared conformance fixtures
                         ▼
Independent portable Rust runtime ──────────────► Browser WebAssembly lab
                         │
                         ▼
RISC-V U-mode world runtime ─► RV64 microkernel ─► durable QEMU disk

The same world and durability contracts ────────► x86_64 kernel + WorldFS
                                                   + capability network
```

| Surface | What is real today | Start here |
| --- | --- | --- |
| Executable specification | Pure atomic transitions, 17 invariants, bounded exploration, mutation checks, and crash-publication refinement | `npm run demo` |
| Portable runtime | Independent Rust transitions plus deterministic sandboxed WebAssembly actors with no ambient imports | `npm run demo:rust` |
| RISC-V release 0.1.0 | Freestanding RV64 kernel, Sv39-isolated U-mode tasks, capability IPC, durable records, alternating heads, and reboot recovery | `npm run demo:release` |
| x86_64 track (X3) | One 128 MiB BIOS/UEFI image with framebuffer shell, copy-on-write WorldFS, virtio persistence, and capability-mediated UDP | `npm run demo:x86` |

The TypeScript model is authoritative. Rust overlaps it through shared
fixtures but remains an independent implementation rather than a copied
oracle. The browser runs the real Rust/WASM runtime; it does not pretend to be
the hardware kernel.

## Run the complete 0.1.0 story

Requirements: **Node.js 24+**, **rustup**, and `qemu-system-riscv64`.

```sh
npm ci
npm run demo:release
```

The command builds a versioned release and boots three independent virtual
machines against one virtual disk:

1. create and flush a world snapshot;
2. reboot, recover it, and durably publish `DispatchStarted`;
3. record a simulated ambiguous result, reboot again, recover the ambiguity,
   and refuse an invented retry.

The package is written to `dist/reversible-world-machine-0.1.0/`. Its browser
laboratory runs with:

```sh
node dist/reversible-world-machine-0.1.0/demo.mjs web
```

## Boot the x86_64 image

The active X3 track produces `dist/x86_64/rwm-x86_64.img`: one raw image that
boots through legacy BIOS and UEFI into the same freestanding Rust kernel.

```sh
npm run gate:x3:x86       # build and verify BIOS, UEFI, storage, and network
npm run demo:x86          # graphical BIOS demonstration
npm run demo:x86 -- uefi  # graphical UEFI demonstration
npm run demo:x86:network  # isolated host ↔ kernel Ethernet/UDP exchange
```

Read the [build and image guide](docs/X86_64_IMAGE.md) for the full host
requirements and safety notes before writing the image to removable media.
The [platform contract](docs/X86_64_PLATFORM.md) defines the supported QEMU
profile, milestone boundaries, and physical-hardware limits.

## Explore from source

| Command | Demonstration |
| --- | --- |
| `npm run demo` | TypeScript reference story |
| `npm run demo:rust` | Portable Rust host story |
| `npm run demo:sandbox` | WebAssembly sandbox success and denial matrix |
| `npm run demo:web` | Source-tree browser laboratory |
| `npm run demo:kernel` | Diskless RISC-V kernel contract |
| `npm run demo:persistence` | Three QEMU boots sharing one durable disk |
| `npm run demo:x86` | Flashable x86_64 graphical nucleus |
| `npm run demo:x86:network` | Capability-mediated network demonstration |

## Verification

```sh
npm run verify            # complete semantic TypeScript and Rust suites
npm run gate:m6           # durability and kernel builder self-gate
npm run gate:m7:release   # reproducibility and packaged demos
npm run gate:m7           # complete 0.1.0 demonstration-release self-gate
npm run gate:x3:x86       # current x86_64 milestone gate
```

These checks are reproducible, bounded builder evidence for the declared
scenarios and toolchain. They are not an independent audit, an exactly-once
guarantee, or a global formal proof. The
[claim-to-evidence map](docs/CLAIM_EVIDENCE.md) connects every release claim
to a visible demonstration, automated check, and governing contract.

## Repository map

```text
model/          authoritative TypeScript transition model
durability/     publication and recovery refinement model
rust/           independent portable and kernel implementations
conformance/    shared TypeScript ↔ Rust fixtures
demo/           human-readable demonstrations and browser laboratory
platform/       x86_64 boot, device, image, and test surface
tests/          semantic, negative, and transcript checks
docs/           normative contracts, gates, ADRs, and evidence reports
```

## Deliberate boundaries

Release 0.1.0 is intentionally fixed-capacity and narrow: one RISC-V QEMU
machine, one hart, cooperative tasks, a scalar kernel world projection, 56
durable generations, and a simulated external adapter.

The X3 image adds a framebuffer, PS/2 keyboard shell, reboot-durable WorldFS,
and a bounded Ethernet/IPv4/UDP service on QEMU. It does **not** include SMP,
TCP, DNS, DHCP, Wi-Fi, broad PC device support, a real payment service, or an
exactly-once claim. A physical boot does not yet imply persistent WorldFS or
network support on laptop hardware.

## Read the contract

The normative contract:

- [Project charter](docs/PROJECT_CHARTER.md)
- [Durable types](docs/TYPES.md)
- [Logical transitions](docs/TRANSITIONS.md)
- [Invariants](docs/INVARIANTS.md)
- [Storage refinement model](docs/STORAGE_MODEL.md)

Architecture, evidence, and operations:

- [Architecture](docs/ARCHITECTURE.md)
- [Threat model](docs/THREAT_MODEL.md)
- [Claim-to-evidence map](docs/CLAIM_EVIDENCE.md)
- [Build and release instructions](docs/RELEASE.md)
- [x86_64 image guide](docs/X86_64_IMAGE.md)
- [x86_64 platform contract](docs/X86_64_PLATFORM.md)
- [Milestone roadmap](docs/ROADMAP.md)

## License

Ravel OS is available under the [MIT License](LICENSE).
