# Release gates

## Gate vocabulary

- **SELF-GATE**: checks run by the primary builder.
- **ADVERSARIAL AUDIT**: a separate fresh reviewer attempts falsification.
- **PASS**: all required checks passed at the exact reported commit.
- **FAIL**: at least one required check failed, was skipped, or lacks evidence.

A self-gate is never an adversarial audit.

## V0A-BASELINE

Annotated tag: `v0a-baseline`.

Purpose: preserve the completed TypeScript M0 demonstration before portable
Rust work began. It is historical evidence, not a hardened release.

## V0A-HARDENED

Required commands:

```text
npm ci
npm run demo:v0a
npm run explore:v0a
npm run mutation:v0a
npm run refinement:v0a
npm run gate:v0a
```

Required artifacts:

- `docs/INVARIANT_COVERAGE.md`
- `docs/reports/V0A_HARDENED_REPORT.md`
- machine-readable gate result
- shared TS↔Rust fixture coverage statement
- curated mutation results
- bounded exploration statistics
- durability refinement statistics

Exit criterion: SELF-GATE PASS at a clean commit, followed by a pause for an
independent adversarial review.

Audit history:

- The first independent audit of candidate `e0aa438` returned
  `ADVERSARIAL AUDIT FAIL` with three blockers.
- Remediation requires claim-owner lifecycle authorization, a strict runtime
  JSON domain, intrinsic trusted actor fuel, and fresh adversarial re-review.
- The first re-review of repaired candidate `29be2f4` returned
  `ADVERSARIAL RE-REVIEW FAIL`: inherited prototype properties changed
  byte-identical semantics, while publication and recovery admitted malformed
  or invariant-invalid roots.
- Further remediation requires own-property semantic reads, exact runtime
  command/state/head/root schemas, validation at publication and recovery, a
  new clean self-gate, and another fresh independent re-review.
- Source candidate `ef01d64` completed the new clean schema-3
  `SELF-GATE PASS` with those builder-side repairs. This is not an independent
  result and does not clear the gate.
- The second re-review of source candidate `ef01d64` (with evidence-only child
  `689e955`) returned `ADVERSARIAL RE-REVIEW FAIL`: inherited array iteration
  and methods changed byte-identical command/evaluator results, and trusted
  publication overflowed a maximum-safe generation into an invalid head.
- The next repair must use own descriptor/index array semantics throughout,
  reject generation exhaustion before planning, validate `BufferHead`, extend
  mutants/explorer/refinement evidence, run a new clean self-gate, and receive
  another fresh independent re-review.
- The third re-review of source candidate `7b0b089` (with evidence-only child
  `7e65d66`) returned `ADVERSARIAL RE-REVIEW FAIL`: Proxy descriptors crossed
  canonical ingress, duplicate identifier arrays survived recovery, and
  maximum semantic counters made `apply` throw.
- Those three concrete defect classes are repaired before M1. By explicit
  project-owner direction, further V0A adversarial review is deferred; this
  permits implementation progress but does not grant the V0A-HARDENED label.
- A later self-gate does not erase or relabel the failed audit.

The machine-readable result is written to:

```text
gate-results/V0A_HARDENED.json
```

## M1 — Portable deterministic runtime

Entry: every concrete blocker reported through the third re-review passes
builder verification. Independent V0A-HARDENED clearance is deferred by
project-owner direction and remains distinct from M1 implementation progress.

Required commands:

```text
npm ci
npm run conformance:m1
npm run determinism:m1
npm run gate:m1:wasm
npm run gate:m1
```

Required artifacts:

- `conformance/m1-portable.json`
- `docs/reports/M1_PORTABLE_RUNTIME_REPORT.md`
- `gate-results/M1_PORTABLE_RUNTIME.json`

Exit:

- full overlapping transition agreement with the TypeScript oracle;
- host and WebAssembly execution;
- deterministic fuel-bounded actors;
- no ambient host authority;
- complete human-readable M0-equivalent Rust demo.

The M1 self-gate is builder evidence, not an independent audit and not a
retroactive V0A-HARDENED label.

Candidate history:

- Source commit `7fb3b77893e47c840163d40c091733e1b586170b` completed a clean
  `SELF-GATE PASS`. The exact machine-readable result is preserved separately
  from the source commit.

## M2 — Sandboxed WebAssembly actors

Entry: M1 gate passes.

Exit:

- a validated user actor module executes through a serialized
  `TurnContext`/`TurnResult` ABI;
- the guest has no ambient imports, clocks, network, filesystem, environment,
  or entropy;
- fixed module, memory, feature, and fuel limits are enforced;
- equivalent replay produces the same complete receipt;
- unavailable imports, missing capabilities, malformed modules, invalid ABI
  results, and fuel exhaustion are explicit state-preserving faults;
- the browser accepts real uploaded actor bytes and explains every visible
  denial without relying on JavaScript semantics;
- a machine-readable M2 self-gate result records the exact tested commit.

Required commands:

```text
npm ci
npm run determinism:m2
npm run gate:m2:wasm
npm run demo:sandbox
npm run gate:m2
```

Required artifacts:

- `docs/SANDBOX_ABI.md`
- `docs/reports/M2_SANDBOXED_WASM_ACTORS_REPORT.md`
- `gate-results/M2_SANDBOXED_WASM_ACTORS.json`

The host and browser reuse `world-sandbox`; replay agreement between them is
not independent implementation agreement. The M2 self-gate is builder
evidence and does not relabel the deferred V0A audit.

Candidate history:

- Source commit `0cebdc8622c7aaacc4699ce1be269c165cba6bfb`
  completed a clean `SELF-GATE PASS`. The exact machine-readable result is
  preserved separately from the source commit.

## M3 — Bootable RISC-V nucleus

Entry: M2 gate passes.

Exit:

- a freestanding RV64 ELF boots directly on one QEMU `virt` hart without
  OpenSBI or other firmware;
- UART, machine traps, deterministic 4 KiB frame allocation, and Sv39 page
  tables are active;
- two tasks execute in U-mode with independent physical code, data, and stack
  pages;
- deliberate kernel reads and writes produce expected load/store page faults;
- repeated fresh boots produce a byte-identical complete UART transcript;
- controlled shutdown has a machine-readable pass/fail marker and exit status;
- a machine-readable M3 self-gate result records the exact tested commit and
  ELF digest.

Required commands:

```text
npm ci
npm run verify
npm run gate:m3:kernel
npm run determinism:m3
npm run demo:kernel
npm run gate:m3
```

Required artifacts:

- `docs/KERNEL_BOOT.md`
- `docs/reports/M3_BOOTABLE_RISCV_NUCLEUS_REPORT.md`
- `gate-results/M3_BOOTABLE_RISCV_NUCLEUS.json`

M3 is bounded hardware-isolation evidence for the declared QEMU/toolchain
combination. It is not an independent audit, a physical-board portability
claim, or the M4 capability microkernel.

Candidate history:

- Source commit `c3338e5e7b348cfd1a2bd6050b796729b2485d36`
  completed a clean `SELF-GATE PASS`. The exact machine-readable result and
  report update are preserved separately from the source commit.

## M4 — Capability microkernel

Entry: boot nucleus gate passes.

Exit:

- fixed typed capability entries represent frames, address spaces, tasks,
  endpoints, and IRQs;
- user handles are task-local and generation-checked;
- attenuation and transfer cannot amplify rights;
- deletion invalidates stale handles, including after slot reuse;
- bounded revocation either changes nothing or removes every live descendant
  within the supplied budget;
- U-mode endpoint receive/send syscalls authorize against the current task;
- an authorized task delivers `42`, while a task copying the same raw handle
  receives a visible denial;
- four cooperative activations and the complete QEMU transcript are
  deterministic;
- a machine-readable M4 self-gate records the exact commit and ELF digest.

Required commands:

```text
npm ci
npm run verify
npm run gate:m4:kernel
npm run determinism:m4
npm run demo:kernel
npm run gate:m4
```

Required artifacts:

- `docs/CAPABILITY_KERNEL.md`
- `docs/reports/M4_CAPABILITY_MICROKERNEL_REPORT.md`
- `gate-results/M4_CAPABILITY_MICROKERNEL.json`

M4 is a fixed-capacity cooperative slice, not a claim of general preemptive
scheduling, full userspace capability management, physical IRQ delivery, or
global proof.

Candidate history:

- Source commit `e171c2499d48d6cf545c12cf450bf4301fc0894d`
  completed a clean `SELF-GATE PASS`. The exact machine-readable result and
  report update are preserved separately from the source commit.

## M5 — World runtime on the kernel

Entry: capability kernel gate passes.

Exit:

- portable actor runtime above kernel IPC;
- atomic turns, mailboxes, supervisor faults, fork, and provenance on QEMU;
- host and kernel transcripts describe the same logical trace;
- `world explain` resolves the kernel demonstration.

Current M5 slice additionally requires:

- the same `no_std` runtime function runs in host projection and U-mode;
- observation input crosses a capability-authorized mailbox endpoint;
- successful and supervised-fault traces have the declared atomic states;
- fork, frontier winner, stale denial, reversible intent, and provenance are
  visible in the exact QEMU transcript;
- zero external adapter calls;
- three fresh boots are byte-identical.

Required artifacts:

- `docs/WORLD_RUNTIME.md`
- `docs/reports/M5_WORLD_RUNTIME_REPORT.md`
- `gate-results/M5_WORLD_RUNTIME.json`

Candidate history:

- Source commit `6d8b804cf8794d06daab369e01a4b93bea2a1990`
  completed a clean `SELF-GATE PASS`; evidence remains bounded to the declared
  scalar in-memory slice.

## M6 — Persistence and RealityBroker

Entry: the world runtime runs above the kernel capability boundary.

Exit:

- virtio-backed durable world store and exact before/after recovery;
- reboot, snapshot, fork, and deterministic replay on QEMU;
- controlled RealityBroker simulation with explicit ambiguity;
- competing branches cannot materialize one frontier position twice.

Current M6 slice additionally requires:

- exact fixed-format records with SHA-256 content identities and alternating
  checked `SystemHead` slots;
- enumeration of every publication crash prefix in the declared volatile /
  stable block model;
- fallback from a corrupt newest head to the previous valid generation;
- three independent QEMU processes recovering one shared virtio disk;
- durable `DispatchStarted` before adapter eligibility;
- an `Ambiguous` terminal outcome that survives another reboot without retry;
- two fresh persistent scenarios with byte-identical corresponding
  transcripts.

Required commands:

```text
npm ci
npm run verify
npm run gate:m6:kernel
npm run determinism:m6
npm run demo:persistence
npm run gate:m6
```

Required artifacts:

- `docs/PERSISTENCE.md`
- `docs/reports/M6_DURABLE_REALITY_BROKER_REPORT.md`
- `gate-results/M6_DURABLE_REALITY_BROKER.json`

The forced-crash checks are bounded to the exact fixed codec and in-memory
volatile/stable block model. QEMU evidence covers clean process restart
through a shared raw image. Neither is a global hardware proof or independent
audit.

Candidate history:

- Source commit `4dabed5874dbf85ab7c728027caa552387ec3f8d`
  completed a clean `SELF-GATE PASS`. The exact machine-readable result and
  report update are preserved separately from the source commit.

## Release

Entry: all previous gates pass.

Exit:

- tagged reproducible WebAssembly and QEMU artifacts;
- clean-machine instructions;
- all acceptance criteria mapped to current evidence;
- independent adversarial audit with no unresolved release blocker.

The M7 demonstration-release self-gate requires:

- package version `0.1.0` and pinned Rust 1.96.0 components/targets;
- a freestanding RV64 ELF, blank durable disk, browser WASM/static files,
  guided launcher, package README, and per-file SHA-256 manifest;
- two consecutive builds with byte-identical manifests;
- every manifest size and digest verified;
- the packaged three-boot QEMU tour run from a temporary copy;
- packaged browser routes fetched over HTTP;
- the shipped WASM compiled with zero ambient imports and expected exports;
- architecture, threat-model, release, and claim-to-evidence documents.

Required commands:

```text
npm ci
npm run verify
npm run gate:m6:kernel
npm run gate:m2:wasm
npm run gate:m7:release
npm run gate:m7
```

Required artifacts:

- `docs/ARCHITECTURE.md`
- `docs/THREAT_MODEL.md`
- `docs/CLAIM_EVIDENCE.md`
- `docs/RELEASE.md`
- `docs/reports/M7_DEMONSTRATION_RELEASE_REPORT.md`
- `gate-results/M7_DEMONSTRATION_RELEASE.json`

A clean M7 self-gate completes builder-owned implementation and packaging.
It does not satisfy the independent-audit exit item by itself. Without a fresh
independent PASS the tag is an educational demonstration release, not a
hardened security release.

Candidate history:

- Source commit `a053ed01e585413111e51bfba0ad2ddf07d2ae70`
  completed a clean `SELF-GATE PASS` and is annotated locally as `v0.1.0`.
  The exact machine-readable result and final report are preserved in an
  evidence-only child commit.
