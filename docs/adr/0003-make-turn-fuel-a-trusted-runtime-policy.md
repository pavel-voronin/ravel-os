# ADR 0003: Make turn fuel a trusted runtime policy

Status: Proposed
Date: 2026-07-27

## Context

`step_actor` previously exposed an optional `fuel` field. The transition
forwarded that field directly into evaluation, falling back to
`ActorDefinition.defaultFuel`.

For one byte-identical pre-state and input envelope, an external caller could
omit the field and commit the turn or provide zero and force `OutOfFuel`.
Independent audit demonstrated that the public transition therefore selected
the fault, contrary to I11.

## Decision

- The public `step_actor` command contains only `worldId` and `actorId`.
- A runtime command that attempts to include `fuel` is rejected before actor
  evaluation and leaves state unchanged.
- `ActorDefinition` does not contain a caller-configurable fuel field.
- V0A's trusted sequencer supplies the fixed `V0_ACTOR_TURN_FUEL` policy and
  records its policy name in `TurnContext.configuration`.
- The evaluator still receives explicit fuel and deterministically returns
  `OutOfFuel` when the actor's work exceeds that trusted budget.

Later runtimes may replace the fixed constant with a versioned trusted
configuration. That configuration must already be part of the committed
pre-state or runtime contract; it must not be a per-turn caller choice.

## Invariants affected

- I2 is clarified: byte-identical `TurnContext` includes trusted fuel policy,
  not an uncommitted caller override.
- I11 is strengthened: a public caller cannot select a fault either through a
  fault command or through per-turn fuel.
- I16 continues to require that the policy be explicit and deterministic.

## Alternatives considered

- **Keep optional fuel and authorize only some callers.** Rejected because V0A
  has no capability for sequencer-policy mutation and the command remains
  ambiguous.
- **Ignore the extra field silently.** Rejected because explicit rejection
  makes attempts visible and proves state-preserving command validation.
- **Put `defaultFuel` in each actor definition.** Rejected for V0A because
  actor creation currently accepts a caller-provided definition and therefore
  does not establish a trusted policy boundary.
- **Remove fuel accounting.** Rejected because bounded deterministic
  evaluation is a required portable-runtime property.

## Compatibility and migration

Existing V0A actor definitions lose `defaultFuel`; their runtime budget is the
fixed value 10. That was the value in every existing fixture, so successful
and faulted demonstration behavior is preserved.

Serialized world hashes change because `defaultFuel` is removed from actor
definitions and creation history, and the policy label enters turn context.
No released persistent V0A format exists. Determinism fixtures are regenerated
only through a new gate candidate; semantic identifier fixtures remain
unchanged.

## Required evidence

- Regression from one pre-state proving normal `step_actor` commits while an
  injected `fuel` field is rejected without mutation.
- Existing deterministic `OutOfFuel` regression using the trusted budget.
- Curated `caller-controls-step-fuel` mutant.
- Bounded normal-versus-injected fuel-policy subspace.
- Three-process deterministic replay.
- Full V0A self-gate and fresh adversarial re-review.

## Consequences and unresolved risks

V0A has one fixed budget for every actor turn. Per-module and per-world policy
arrives only with a versioned trusted runtime configuration.

The TypeScript evaluator is still trusted code and can access ambient host
authority. Fixed fuel closes the reproduced public selection channel but does
not provide a secure sandbox; that remains M1 WebAssembly work.
