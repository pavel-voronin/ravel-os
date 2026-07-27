# ADR 0004: Semantic reads use own JSON properties

Status: Proposed
Date: 2026-07-27

## Context

The strict canonicalizer encoded only own enumerable data properties, but
command dispatch and the actor evaluator used ordinary JavaScript property
reads. Ordinary reads consult the prototype chain.

Independent re-review demonstrated two byte-identical counterexamples. A
message `{amount: 1}` changed from deterministic fault to committed increment
after a non-enumerable `Object.prototype.kind = "increment"` was installed. A
public object without `kind` changed from rejection to `step_actor` after
`Object.prototype.kind = "step_actor"`. Canonical bytes did not change in
either trace.

Record maps had the same ambient namespace risk: identifiers such as
`__proto__`, `constructor`, and `toString` could collide with inherited
properties even though those properties were absent from canonical JSON.

A later independent re-review found the same defect class in arrays. A
`create_actor` command changed from `UnknownSendTarget` rejection to
application when its byte-identical `sendTargets` array inherited an empty
`Symbol.iterator`. A valid evaluator context changed from `Committed` to
`InvalidCapabilityOperation` when its byte-identical rights array inherited
`includes() => false`.

## Decision

- Only own enumerable data properties are semantic JSON fields.
- Semantic arrays are dense sequences defined by their own `length` data
  descriptor and own enumerable index data descriptors from zero through
  `length - 1`.
- Semantic array traversal and membership use those descriptors directly.
  Inherited iterators and inherited methods such as `map`, `includes`, `find`,
  `every`, or `forEach` never supply, hide, reorder, or authorize elements.
- Every public command variant has an exact runtime schema. Its `kind` and all
  operands must be own data properties.
- Actor definitions, turn-context inputs, message discriminants and operands,
  durable-state fields, and capability views are read through own-property
  accessors.
- Semantic record-map lookup ignores inherited properties.
- Semantic record-map insertion defines an own enumerable data property,
  including for keys such as `__proto__`.
- Missing or inherited command discriminants are rejected before cloning or
  transition dispatch.

The prototype of a permitted plain JSON object remains an implementation
detail, not part of its semantic content.

## Invariants affected

- I2 is strengthened: byte-identical canonical turn contexts have identical
  evaluation results even if ambient prototype objects differ.
- I3 applies to inherited or malformed command variants as well as ordinary
  transition rejections.
- I16 explicitly excludes the prototype chain as ambient evaluation input.

## Alternatives considered

- **Require every object to have a null prototype.** Rejected because ordinary
  JSON parsers and existing fixtures create `Object.prototype` objects; the
  portable JSON contract should not depend on JavaScript allocation style.
- **Freeze `Object.prototype` at startup.** Rejected because it mutates host
  process policy and does not protect objects with other permitted prototype
  arrangements or unsafe record-map keys.
- **Require `Array.prototype` identity.** Rejected because an array's
  allocation prototype is not canonical JSON content. Descriptor/index
  traversal preserves one meaning for the same accepted canonical bytes.
- **Copy every input through JSON serialization.** Rejected because it would
  be an implicit normalization boundary, would duplicate canonical traversal,
  and could hide malformed accessors or unsupported values.
- **Patch only the two reproduced `kind` reads.** Rejected because operands,
  durable counter state, capabilities, and record-map lookup share the same
  semantic defect class.

## Compatibility and migration

Valid commands and states whose fields are own JSON data properties retain
their canonical bytes, semantic identifiers, and transition results.

Callers that relied on inherited fields were never portable JSON callers and
now receive deterministic rejection or missing-field behavior. Identifiers
matching `Object.prototype` names become valid own map keys rather than
colliding with ambient host properties.

Arrays with custom prototypes remain valid when their own dense elements form
canonical JSON. Their inherited iterator and helper methods are ignored, so
changing only the prototype cannot change command or evaluator results.

Rust behavior is unchanged because `serde_json` objects do not expose a
JavaScript prototype chain. No conformance fixture changes are required.

## Required evidence

- Direct evaluator regression under `Object.prototype.kind = "increment"`.
- Public command regression under `Object.prototype.kind = "step_actor"`.
- Missing-operand regression proving an inherited operand is not accepted.
- Record-key regression for `__proto__`, `constructor`, and `toString`.
- Exact byte-identical `sendTargets` iterator and capability-rights `includes`
  regressions.
- Curated `prototype-inherited-discriminant` and
  `array-prototype-controls-semantics` mutants.
- Declared bounded clean-versus-polluted prototype subspace covering four
  fixed pairs: two object-field cases and two array-behavior cases.
- Full clean V0A self-gate and fresh independent re-review.

## Consequences and unresolved risks

Runtime property access is more explicit and verbose. This is accepted because
the distinction between canonical bytes and JavaScript inheritance is a
security and determinism boundary.

The TypeScript evaluator remains trusted code and still lacks a WebAssembly
capability sandbox. This ADR removes a demonstrated ambient input from current
V0A semantics; it does not claim to eliminate every possible host API access
from arbitrary future evaluator code.
