# ADR 0001: Claim authority remains with the reserving world

Status: Proposed
Date: 2026-07-27

## Context

The V0A model gave each external frontier position one global `ClaimRecord`,
but a fork cloned the owning world's local `Reserved` or `DispatchStarted`
intent status. The dispatch and outcome commands trusted that local status
without checking `ClaimRecord.worldId`.

Consequently, a child fork could advance the parent's claim independently.
Two worlds could record contradictory outcomes for one frontier position while
the structural invariant checker still accepted the state. Independent audit
reproduced this trace after the original V0A self-gate.

## Decision

`ClaimRecord.worldId` is the sole authority to progress a claim across the
external boundary.

- A fork may retain a snapshot of a claimed intent as historical execution
  state, but that snapshot grants no dispatch or outcome authority.
- `mark_dispatch_started` and `record_effect_outcome` must match the claim's
  world, intent, domain, and position.
- A dispatch or outcome history record must be written by the claim owner.
- Each claim has at most one `DispatchStarted` history record, one terminal
  outcome history record, and one terminal outcome evidence record.
- Rejection for a non-owner leaves the complete semantic state unchanged.

## Invariants affected

- I5 is strengthened: an isolated child authority domain does not inherit
  progression authority for an existing external claim.
- I7 is clarified: uniqueness covers the authority and lifecycle attached to
  a frontier position, not only uniqueness of the `ClaimRecord` object.
- I10 requires the durable dispatch marker to be written by the claim owner.
- I13 requires dispatch and outcome provenance to identify that owner.

No frontier position becomes reusable, and the logical shape of a claim does
not change.

## Alternatives considered

- **Reject every fork containing a claimed intent.** This is safe but
  unnecessarily prevents snapshots of worlds with external history.
- **Reset copied claimed intents to `Pending`.** Rejected because it could
  rematerialize the same semantic intent at a later frontier position.
- **Copy the claim and assign it to the child.** Rejected because two claim
  authorities would then refer to one irreversible action.
- **Add a new inert intent status.** This may become useful later, but it is
  unnecessary while command authorization is defined by the global claim.

## Compatibility and migration

States containing a copied claimed status remain readable. The copied status
is inert when its world is not `ClaimRecord.worldId`.

Any state containing dispatch or outcome history written by a non-owner, more
than one terminal outcome for a claim, or mismatched claim provenance is now
invalid and must not be recovered as a valid system root.

The Rust overlap gains the same claim-owner authorization rule.

## Required evidence

- TypeScript regression for fork-after-reservation and
  fork-after-`DispatchStarted`.
- Structural rejection of contradictory terminal outcomes.
- Curated `fork-reuses-live-claim-authority` mutant.
- Bounded fork-after-claim dispatch and outcome exploration.
- Shared TS↔Rust conformance fixture and independent Rust transition.
- Full V0A self-gate and a fresh adversarial re-review.

## Consequences and unresolved risks

Forks can display an inherited `Reserved` or `DispatchStarted` status that they
cannot progress. User-facing tools must distinguish observed lifecycle state
from authority to advance it.

There is still no real adapter, cancellation transition, or concurrent
storage implementation. This decision prevents the reproduced logical
double-dispatch path but does not prove physical exactly-once behavior.
