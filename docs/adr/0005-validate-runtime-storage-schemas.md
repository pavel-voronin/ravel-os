# ADR 0005: Validate runtime storage schemas

Status: Proposed
Date: 2026-07-27

## Context

Canonical JSON validation established that a value had an unambiguous portable
encoding, but it did not establish that the value was a `SystemState`.

Independent re-review installed a higher-generation, correctly checksummed
head whose content hash matched `{}`; recovery selected `{}`. Array-backed map
fields also passed the old invariant traversal. Separately, a shape-valid
state with frontier `99` and no claim was rejected by the invariant checker
but accepted by `buildTransitionPlan`, published through all four storage
microsteps, and recovered. Malformed heads, including `generation: NaN`, could
throw instead of being ignored.

Thus content hashing protected bytes but did not validate the type or logical
meaning of those bytes.

A later independent re-review found that the maximum valid safe-integer
generation was incremented without checking the result. Trusted planning
constructed generation `9007199254740992`, all four storage microsteps
accepted it, and recovery ignored the invalid published head and returned the
before-state after a complete plan.

## Decision

- `SystemState` has a complete exact runtime shape validator covering every
  nested record, variant, map, array, identifier relationship, and natural
  counter.
- `assertSystemInvariants` runs shape validation before relational invariants.
- `SystemHead` has an exact non-throwing validator for slot, non-negative safe
  generation, hash widths, and checksum.
- `SystemRootRecord` has an exact `{hash, state}` shape and its embedded state
  must satisfy the `SystemState` runtime schema.
- `initializeStorage` and `buildTransitionPlan` validate full shape and logical
  invariants before hashing or constructing publication steps.
- A transition plan additionally requires its before-state hash to equal the
  recovered durable head.
- If the current valid head generation is `Number.MAX_SAFE_INTEGER`,
  publication is exhausted and planning fails before any root or head storage
  step is constructed.
- Trusted planning validates the complete next `SystemHead` after computing
  it. The storage machine independently rejects an invalid `BufferHead`
  operand before buffering or publishing it.
- Recovery considers only own durable records whose record hash, content hash,
  full state schema, and logical invariants all validate.
- Malformed heads and invalid roots are skipped as candidates. If no candidate
  remains, recovery fails with `No valid durable SystemHead`.

Publication rejection and recovery skipping are intentionally different:
trusted code must not create an invalid plan, while recovery must tolerate
invalid or torn durable candidates and continue to an older valid slot.

## Invariants affected

- I17 is strengthened from canonical-byte integrity to valid-state refinement.
  The exact before and after values must both be schema-valid and
  invariant-valid `SystemState` values.
- I2 and I16 benefit from exact variant discriminants and own-field validation,
  but prototype independence is governed separately by ADR 0004.

## Alternatives considered

- **Treat TypeScript interfaces as sufficient.** Rejected because persistence,
  foreign runtimes, corruption, casts, and untyped callers cross the erased
  TypeScript boundary.
- **Validate only during recovery.** Rejected because the publication model
  would still construct and execute a plan for an impossible logical state.
- **Validate only content hashes.** Rejected because `{}` can have a perfectly
  correct content hash without being a `SystemState`.
- **Catch every recovery exception and skip the candidate.** Rejected because
  it would hide implementation defects. Known schema and invariant failures
  are candidate invalidity; unexpected exceptions still propagate.
- **Assume storage never contains malformed heads.** Rejected because torn or
  corrupt slots are explicitly part of the storage contract.

## Compatibility and migration

Every state produced by valid V0A transitions already satisfies the new exact
schema and relational invariants. Its canonical bytes and root hash are
unchanged.

Previously accepted canonical objects with missing fields, extra fields,
array-backed maps, mismatched map keys, malformed variants, unsafe counters, or
broken logical relationships are invalid roots. Recovery skips them and may
fall back to an older valid head. Importing such data requires explicit
out-of-band repair; it is never silently normalized.

There is no wraparound or automatic generation reset. A store whose selected
head reaches the maximum safe generation requires an explicit future
migration; V0A deterministically rejects further publication before storage
mutation.

No released persistent V0A format exists, so no automatic migration tool is
required at this milestone.

## Required evidence

- Recovery regression for a content-hash-correct `{}` root.
- Shape regressions for top-level and nested array-backed maps.
- Publication and recovery regressions for a shape-valid but
  invariant-invalid frontier.
- Non-throwing recovery regressions for missing fields, non-finite generation,
  and accessor-backed malformed heads.
- Curated `recovery-accepts-schema-invalid-root` and
  `publication-accepts-invariant-invalid-root` mutants.
- Generation-exhaustion regression proving rejection before plan creation,
  direct invalid-`BufferHead` rejection, and curated
  `publication-overflows-head-generation` mutant.
- Refinement-gate evidence for malformed head, schema-invalid root,
  invariant-invalid root, invalid publication rejection, and generation
  exhaustion before planning.
- Existing four-transition crash-prefix refinement.
- Full clean V0A self-gate and fresh independent re-review.

## Consequences and unresolved risks

Publication and recovery now traverse a whole-system snapshot multiple times
for schema, invariants, and hashing. V0A accepts that cost for a small
authoritative model. A later content-addressed implementation may cache
validated immutable nodes, but it must preserve the same validation boundary.

The storage machine still assumes immutable whole-root records and atomic head
slot installation. Real filesystem, block-device, concurrent-writer, flush,
and power-loss behavior remains outside V0A.
