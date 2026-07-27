# ADR 0008: Reject semantic counter exhaustion

Status: Proposed
Date: 2026-07-27

## Context

Frontier and logical-time values at `Number.MAX_SAFE_INTEGER` satisfied the
runtime schema, but transitions incremented them and later threw an invariant
exception instead of returning the promised `Applied | Rejected` result.

## Decision

- `claim_effect` returns `Rejected(FrontierExhausted)` when the matching
  frontier is already the maximum safe integer.
- `step_actor` returns `Rejected(LogicalTimeExhausted)` before evaluation when
  the selected world's logical time is the maximum safe integer.
- Neither counter wraps, rounds, or leaves the safe-integer domain.

## Invariants affected

- I3: exhaustion rejection is state-preserving.
- I9: frontier positions remain monotonic without unsafe wraparound.
- The total logical transition contract remains `Applied | Rejected`.

## Alternatives considered

- Use unsafe JavaScript numbers: rejected because equality and ordering cease
  to represent exact counters.
- Introduce bigint now: rejected because bigint is outside the current
  canonical JSON and cross-language format.

## Compatibility and migration

All non-exhausted states behave unchanged. An exhausted store requires a future
explicit counter-width migration; V0A returns a deterministic rejection.

## Required evidence

- Invariant-valid maximum frontier returns `FrontierExhausted`.
- Invariant-valid maximum logical time returns `LogicalTimeExhausted` without
  evaluator effects.
- Both inputs remain byte-identical after rejection.

## Consequences and unresolved risks

V0A does not define counter-width migration because practical execution cannot
reach these bounds. The rejection keeps current semantics total until a later
format introduces wider counters.
