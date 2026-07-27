# Project instructions

Reversible World Machine separates reversible deterministic computation from
irreversible external commitments. Preserve that thesis in every change.

## Repository map

- `model/` — authoritative TypeScript transition model.
- `durability/` — publication/recovery refinement model.
- `demo/` — human-readable demonstrations.
- `rust/` — independent portable implementation; never a copied TS oracle.
- `conformance/` — shared TS↔Rust fixtures.
- `tests/` — semantic and negative checks.
- `docs/` — normative contracts, gates, ADRs, and reports.

## Hard rules

1. Read the normative documents before architecture changes:
   `TYPES.md`, `TRANSITIONS.md`, `INVARIANTS.md`, `STORAGE_MODEL.md`, and
   `PROJECT_CHARTER.md`.
2. Any architectural invariant change requires a separate ADR in `docs/adr/`.
3. Never weaken an invariant, test, mutation, bound, or failure condition to
   make a gate pass.
4. Host time, entropy, UUIDs, environment, filesystem, and network are not
   valid semantic inputs.
5. Keep logical transitions separate from storage publication microsteps.
6. Describe bounded evidence as bounded; do not claim global proof.
7. Keep commits focused, English, and Conventional Commit formatted.
8. Before a milestone commit, run every gate applicable to that milestone.

Use `npm run gate:v0a` for the V0A self-gate. A self-gate is not an independent
audit.
