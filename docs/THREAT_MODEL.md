# Threat model for release 0.1.0

This is an educational fixed-scenario system. The threat model protects the
declared semantics from untrusted actor code, unprivileged tasks, competing
world branches, malformed durable state, and modeled publication crashes. It
does not claim protection from a malicious kernel, emulator, compiler, or
physical attacker.

## Protected assets

- committed actor state and causal provenance;
- capability authority and task-local handle meaning;
- uniqueness and monotonicity of the external frontier;
- the durable distinction between `Reserved`, `DispatchStarted`, and a
  terminal external outcome;
- recoverability of one complete logical state rather than a torn hybrid;
- deterministic replay under byte-identical canonical input.

## Adversaries and failures in scope

| Adversary or failure | Required behavior | Current mechanism |
|---|---|---|
| Actor asks for clocks, files, network, environment, entropy, or an undeclared import | Reject before an accepted turn | Outer WASM has zero imports; nested module imports and ABI are validated |
| Actor loops forever or returns an invalid result | Stop at a trusted bound with no partial state/effect | Fixed fuel and complete `TurnResult` validation |
| U-mode task reads or writes kernel memory | Hardware fault, then controlled recovery | Separate Sv39 mappings and load/store page-fault checks |
| Task copies another task's numeric handle | Deny current-task authorization | Task-local generation-checked capability tables |
| Capability operation amplifies authority | Reject without partial change | Subset-only attenuation/transfer and preflighted revocation |
| Two equivalent branches claim one frontier position | At most one publication wins | Owner-bound claim plus recovered-base comparison |
| Crash interrupts publication | Recover exact before or exact after | Root-before-head protocol and double checked heads |
| Newest head or referenced record is corrupt | Ignore invalid candidate | Checksum, SHA-256 identity, exact schema, invariant validation |
| Adapter result is uncertain | Persist uncertainty; do not invent success, failure, or retry | Terminal `Ambiguous` outcome recovered on the next boot |
| Build is silently different | Detect changed shipped bytes | Pinned Rust 1.96.0 and per-file SHA-256 manifest compared across two builds |

## Trusted computing base

The current trusted base includes:

- the normative transition and storage contracts;
- the Rust compiler/linker and pinned standard toolchain components;
- `world-core`, `world-sandbox`, `world-user-runtime`, `world-durable`, the
  microkernel, and SHA-256 implementation;
- QEMU's RV64 CPU, Sv39, virtio-mmio, block flush, and finisher behavior;
- the host operating system while building and running QEMU;
- the release JavaScript loader for faithful display and byte transport.

The TypeScript reference model is trusted as the specification, but overlapping
portable Rust conformance provides some independent implementation evidence.
The host and browser are not independent for M2 because both execute the same
Rust sandbox.

## Out of scope

- a malicious or compromised kernel, QEMU, compiler, linker, package registry,
  or host OS;
- timing, cache, speculative-execution, power, electromagnetic, or other side
  channels;
- denial of service, fairness, hard real-time scheduling, and hostile resource
  exhaustion outside declared fixed bounds;
- physical disks with vendor-specific persistence behavior or physical RISC-V
  boards;
- networking, filesystems, users, POSIX, a shell, SMP, preemption, PCI, or
  hot-plug;
- confidentiality or authentication of the raw disk image;
- collision resistance as a formal proof, signatures, secure boot, rollback
  protection, or remote attestation;
- exactly-once behavior of a real external service;
- automatic resolution of `Ambiguous`;
- unbounded history, garbage collection, compaction, or migration from schema
  version 1;
- global formal proof or an independent final adversarial audit.

## Residual risk

Crash-prefix enumeration is exhaustive only for the four declared publication
microsteps and the in-memory volatile/stable block model. QEMU demonstrates
clean process restarts through a shared image, not host power removal at every
virtio instruction. A production adapter would also need a domain-specific
idempotency and reconciliation policy; this release deliberately stops at
explicit uncertainty.
