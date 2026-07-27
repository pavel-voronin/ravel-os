# Project charter

## Mission

Build a capability-secure deterministic world machine in which durable
computation is expressed as atomic actor turns, worlds can be forked and
replayed, and irreversible effects cross an explicit monotonic commitment
boundary.

The final system must run as:

1. an executable reference specification;
2. a portable Rust runtime, including a WebAssembly target;
3. user-space services above a bootable RISC-V microkernel;
4. a flashable x86_64 educational-OS image that incrementally hosts a
   capability shell, durable WorldFS, graphical console, and explicit network
   service.

Each layer must expose a demonstration understandable without assembly or
kernel knowledge and must be backed by automated negative tests.

## Non-negotiable claims

- Authority is explicit and capability-based.
- Durable actor turns commit completely or not at all.
- Equivalent inputs have deterministic semantic results.
- Forked worlds have isolated authority domains.
- External commitment positions are monotonic and unique.
- External uncertainty is recorded, not hidden behind an exactly-once claim.
- Provenance explains all transitions inside the model and stops at an
  explicit evidence or uncertainty boundary.
- Storage recovery yields the exact logical state before or after publication,
  never a hybrid.

These claims are refined by `TYPES.md`, `TRANSITIONS.md`, `INVARIANTS.md`, and
`STORAGE_MODEL.md`.

## Normative documents

The following documents are normative:

- `docs/TYPES.md`
- `docs/TRANSITIONS.md`
- `docs/INVARIANTS.md`
- `docs/STORAGE_MODEL.md`
- `docs/PROJECT_CHARTER.md`

`README.md`, roadmap documents, reports, demos, and source comments explain or
provide evidence for the contract but do not silently redefine it.

## Change control

Any change to a non-negotiable claim or a numbered invariant requires:

1. a dedicated ADR in `docs/adr/`;
2. an explicit compatibility and migration analysis;
3. updated positive, negative, mutation, and conformance evidence;
4. a focused architecture commit;
5. a new gate result.

Changing a test expectation, explorer bound, or recovery assumption merely to
obtain a passing result is prohibited.

## Evidence hierarchy

From strongest to weakest within this project:

1. independent implementation agreement on a shared fixture;
2. bounded exhaustive exploration with declared configuration;
3. curated mutant killed by a named test;
4. crash-prefix refinement over an explicit storage machine;
5. deterministic automated scenario test;
6. human-readable demonstration;
7. documentation or implementation intent alone.

None of these establishes a global formal proof unless a later gate explicitly
introduces and verifies one.

## Ownership

The primary builder owns implementation, tests, documentation, and self-gates.
A fresh independent thread may perform adversarial review at a major gate.
Self-gate reports must never be described as independent audit results.

## Completion

Release 0.1 completion remains defined by the existing portable runtime,
WebAssembly artifact, and bootable RISC-V evidence. The active x86_64
educational-OS extension is complete only when the additional requirements in
`docs/ACCEPTANCE.md` and `docs/X86_64_PLATFORM.md` have current reproducible
evidence. A successful intermediate x86 gate is not completion of that
extension.
