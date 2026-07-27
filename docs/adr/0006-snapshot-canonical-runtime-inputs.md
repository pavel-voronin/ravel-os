# ADR 0006: Snapshot canonical runtime inputs

Status: Proposed
Date: 2026-07-27

## Context

A JavaScript `Proxy` exposed one set of own descriptors while canonicalizing
and another while the command dispatcher or actor evaluator read the same
object. Equal visible canonical bytes therefore produced different observation
identifiers or different fuel results.

## Decision

- Proxy objects at any depth are outside the TypeScript canonical JSON domain.
- Canonical traversal builds a plain descriptor-derived snapshot while it
  computes canonical bytes.
- Public command dispatch and actor evaluation operate only on that snapshot,
  never on the caller's original object.
- Proxy-backed heads and root records are rejected before descriptor traps.

## Invariants affected

- I2: one accepted canonical `TurnContext` has one evaluator meaning.
- I16: executable descriptor traps are not ambient semantic inputs.

## Alternatives considered

- Re-read the original after validation: rejected because it preserves the
  time-of-check/time-of-use channel.
- Freeze caller objects: rejected because it can invoke Proxy traps and mutates
  objects not owned by the model.

## Compatibility and migration

Plain canonical JSON retains its bytes and meaning. Proxy values were never
portable JSON values and now fail command ingress or evaluator validation.
Rust and serialized JSON inputs are unchanged.

## Required evidence

- Command Proxy rejection before any descriptor trap.
- TurnContext Proxy rejection with stable evaluator fault.
- Existing canonical JSON, prototype, determinism, and recovery tests.

## Consequences and unresolved risks

The TypeScript reference model depends on Node's reliable Proxy detection.
Future WebAssembly actors still require an import-denying sandbox; a snapshot
does not sandbox arbitrary trusted evaluator code.
