# Reversible World Machine

An educational operating-system experiment built around one unusual rule:
computation may be deterministic, reversible, forked, and replayed, while an
irreversible external action must cross a separate durable boundary exactly
once in the machine's own history.

Release 0.1.0 contains:

- an executable TypeScript specification with invariants, bounded exploration,
  mutation checks, and crash-publication refinement;
- independent portable Rust transitions and deterministic sandboxed
  WebAssembly actors with no ambient imports;
- a browser laboratory that runs the real Rust/WASM runtime;
- a freestanding RV64 kernel that boots directly on QEMU `virt`;
- Sv39-isolated U-mode tasks, typed task-local capabilities, synchronous IPC,
  and bounded revocation;
- a U-mode world runtime demonstrating atomic turns, state-preserving faults,
  fork conflict, intent, and provenance;
- a modern virtio-mmio block driver, immutable SHA-256-addressed records,
  alternating durable heads, reboot recovery, and a simulated RealityBroker
  whose ambiguous result cannot silently retry.

The kernel is not Linux, DOS, POSIX, or a hosted program. QEMU loads the
freestanding ELF without firmware. The browser is a separate portable runtime;
it does not pretend to be the hardware kernel.

## Active x86_64 operating-system track

Development after release 0.1.0 adds a conventional, flashable PC boot surface
without changing the world-machine semantics. The current X3 milestone
produces one 128 MiB raw image that boots through both legacy BIOS and UEFI,
enters a freestanding x86_64 Rust kernel, obtains a linear framebuffer, and
opens an interrupt-driven keyboard shell over durable copy-on-write WorldFS
and a capability-mediated virtio network service.

```text
npm run gate:x0:x86       # build image; prove BIOS and UEFI boots in QEMU
npm run gate:x1:x86       # prove IRQ keyboard, shell, and WorldFS semantics
npm run gate:x2:x86       # prove virtio publication and three-boot recovery
npm run gate:x3:x86       # prove denied and durable authorized network paths
npm run demo:x86          # open the graphical BIOS demonstration
npm run demo:x86 -- uefi  # open the graphical UEFI demonstration
npm run demo:x86:network  # explain a real host↔kernel Ethernet/UDP exchange
```

The flashable artifact is `dist/x86_64/rwm-x86_64.img`. See
[the image guide](docs/X86_64_IMAGE.md) before writing it to removable media
and [the platform contract](docs/X86_64_PLATFORM.md) for the staged path to
input/shell, WorldFS, networking, and a declared physical-laptop profile.

## Fastest understandable demonstration

Requirements: Node.js 24+, rustup, and `qemu-system-riscv64`.

```text
npm ci
npm run demo:release
```

This builds a versioned directory and runs three independent virtual machines
against one virtual disk:

1. create and flush a world snapshot;
2. reboot, recover it, persist `DispatchStarted`, then record a simulated
   ambiguous external result;
3. reboot again, recover the ambiguity, and refuse an invented retry.

Each boot also visibly demonstrates hardware isolation, capability-authorized
IPC, the actor turn `7 + 35 = 42`, a state-preserving fault, equivalent forks,
one frontier winner, and causal explanation.

The package is written to:

```text
dist/reversible-world-machine-0.1.0/
```

Run its browser laboratory:

```text
node dist/reversible-world-machine-0.1.0/demo.mjs web
```

## Development demonstrations

```text
npm run demo                 # TypeScript reference story
npm run demo:rust            # portable Rust host story
npm run demo:sandbox         # sandbox success/denial matrix
npm run demo:web             # source-tree browser laboratory
npm run demo:kernel          # diskless kernel contract
npm run demo:persistence     # three QEMU processes with one disk
npm run demo:x86             # flashable x86_64 graphical nucleus
npm run demo:x86:network     # isolated capability-network demonstration
```

## Verification

```text
npm run verify               # complete semantic TypeScript/Rust suites
npm run gate:m6              # durability/kernel builder self-gate
npm run gate:m7:release      # package reproducibility and packaged demos
npm run gate:m7              # complete demonstration-release self-gate
```

Self-gates are builder evidence. They are not independent audits or global
formal proofs.

## Where to read next

- [Architecture](docs/ARCHITECTURE.md)
- [Threat model](docs/THREAT_MODEL.md)
- [Claim-to-evidence map](docs/CLAIM_EVIDENCE.md)
- [Build and release instructions](docs/RELEASE.md)
- [x86_64 image instructions](docs/X86_64_IMAGE.md)
- [x86_64 platform and milestone contract](docs/X86_64_PLATFORM.md)
- [Normative project charter](docs/PROJECT_CHARTER.md)
- [Normative invariants](docs/INVARIANTS.md)
- [Normative storage model](docs/STORAGE_MODEL.md)
- [Milestone roadmap](docs/ROADMAP.md)

The 0.1 runtime remains intentionally fixed-capacity and narrow: one RISC-V
QEMU machine, one hart, cooperative tasks, a scalar kernel world projection,
56 durable generations, and a simulated adapter. X3 adds an x86 image,
framebuffer, PS/2 keyboard, capability shell, legacy virtio-blk driver, and
reboot-durable WorldFS plus a bounded virtio-net Ethernet/IPv4 service on QEMU.
It does not include SMP, TCP, DNS, DHCP, Wi-Fi, broad PC device support, a real
payment service, or an exactly-once claim.
