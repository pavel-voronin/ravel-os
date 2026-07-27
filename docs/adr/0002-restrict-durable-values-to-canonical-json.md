# ADR 0002: Restrict durable values to canonical JSON

Status: Proposed
Date: 2026-07-27

## Context

The TypeScript type `JsonValue` described a JSON-shaped compile-time domain,
but public commands were not checked at runtime. JavaScript values such as
`NaN`, infinity, `undefined`, sparse arrays, accessors, and class instances
could cross the boundary.

The former canonicalizer delegated leaf handling to `JSON.stringify`.
`JSON.stringify(NaN)` is `null`, so a durable root containing `NaN` and a root
containing `null` could receive the same hash. Independent audit demonstrated
that recovery accepted a `NaN` to `null` content substitution under an
unchanged hash.

## Decision

All commands, semantic identifier inputs, invariant-checked states, and
durable roots must belong to a strict runtime JSON domain:

- `null`, booleans, strings, and finite numbers;
- dense arrays containing only JSON-domain values;
- plain objects with string-keyed enumerable data properties whose values are
  in the JSON domain.

The canonicalizer rejects non-finite numbers, `undefined`, bigint, symbol,
function, sparse arrays, cycles, symbol keys, accessors, non-enumerable
members, array side properties, and non-plain object prototypes.

Object keys are sorted before encoding. Invalid public commands are rejected
without state change. Invalid durable roots are ignored during recovery even
when their head checksum and record key look valid.

Negative zero and positive zero use the same JSON numeric representation, as
do other JavaScript spellings of the same finite JSON number. Object identity
is not part of JSON semantics.

## Invariants affected

- I2 and I16 gain an explicit runtime input domain for deterministic
  computation and semantic identifiers.
- I17 is strengthened: the exact before/after states are valid canonical JSON
  states, and a non-JSON root cannot satisfy recovery refinement.

The logical data model remains JSON; this ADR closes a mismatch between its
static declaration and JavaScript runtime behavior.

## Alternatives considered

- **Coerce non-JSON values before hashing.** Rejected because different
  runtime values would share an integrity identity.
- **Use a JavaScript-specific extended encoding.** Rejected because it would
  enlarge the portable contract and diverge from Rust `serde_json::Value`.
- **Validate only `append_observation`.** Rejected because actor state,
  outcome details, operator evidence, malformed recovered roots, and future
  commands could reintroduce the same collision class.
- **Rely only on TypeScript types.** Rejected because callers, fixtures,
  persistence corruption, and foreign runtimes are not constrained by erased
  TypeScript types.

## Compatibility and migration

Every existing valid V0A fixture already lies in the strict JSON domain and
retains its canonical bytes and semantic identifiers.

Previously admitted non-JSON states are invalid and require explicit
out-of-band migration before they can be imported. Recovery must not silently
coerce them.

Rust semantic fixtures already use `serde_json::Value`, whose numeric model
cannot represent `NaN` or infinity.

## Required evidence

- Direct rejection tests for all listed non-JSON value classes.
- Public ingress regression proving rejection is state preserving.
- Recovery regression for a higher valid-looking head with a non-JSON root.
- Curated `canonicalizer-coerces-non-json` mutant.
- Bounded observation-ingress subspace for representative invalid values.
- Existing deterministic TS↔Rust identifier fixtures remain unchanged.
- Full V0A self-gate and fresh adversarial re-review.

## Consequences and unresolved risks

Runtime validation adds traversal cost before commands and during invariant
checking. V0A accepts that cost in exchange for one portable integrity domain.

Canonical JSON does not encode object alias identity. The implementation uses
deep cloning for real forks, but a future zero-copy representation will need
separate ownership validation rather than relying on content hashes.
