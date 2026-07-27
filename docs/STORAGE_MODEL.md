# Storage refinement model

Logical components share one physical transactional publication boundary:

```text
SystemRoot
  worlds
  externalDomains
  claims
  observations/evidence
  history
```

This is required because `claim_effect` advances a global frontier and a world
cursor in one logical transition.

## Assumptions

- Records are immutable.
- Writes may be lost before flush.
- Flushed records do not change in place.
- Publication validates the exact `SystemState` runtime schema and all logical
  invariants before constructing any storage microstep.
- A candidate system root is written and flushed before head publication.
- `SystemHead` uses two independently checksummed generation slots.
- A valid `SystemHead` is an exact object with own data fields `slot`,
  `generation`, `rootHash`, and `checksum`; the slot is `A` or `B`, generation
  is a non-negative safe integer, hashes have their required lowercase
  hexadecimal widths, and the checksum recomputes exactly.
- A selected head at `Number.MAX_SAFE_INTEGER` exhausts V0A publication.
  Planning rejects it before constructing `WriteRecord`; generations never
  wrap, round, or leave the safe-integer domain.
- Installing one slot is atomic; a torn, malformed, non-finite, or invalid slot
  is ignored without trying to interpret its root.
- Recovery selects the valid highest-generation slot whose own root record
  exists and has the exact `{hash, state}` schema.
- Recovery recomputes the canonical root hash, validates the complete
  `SystemState` runtime schema, runs all logical invariants, and ignores roots
  that are non-JSON, malformed, invariant-invalid, missing, corrupt, or
  mismatched.
- Duplicate inbox, history, capability-reference, or self-lineage structures
  are invalid roots; recovery never deduplicates or normalizes them.
- Records unreachable from the recovered head are garbage.
- An external adapter is called only after durable `DispatchStarted`.

## Publication plan

```text
WriteRecord(new SystemRoot)
FlushRecord
WriteHead(inactive slot, generation + 1, root hash, checksum)
FlushHeadAtomically
```

The plan exists only if both its before-state and after-state pass full runtime
shape and logical invariant validation, and the before-state hash equals the
currently recovered durable head. Invalid logical states fail before
`WriteRecord`. The computed next head must pass the complete `SystemHead`
validator before the plan is returned, and the storage machine rejects an
invalid head again at its buffer boundary.

A crash clears all unflushed writes. For every prefix of the plan, recovery
must return either the exact logical before-state or the exact logical
after-state.

“Exact” is defined over the canonical JSON state. JavaScript-only values such
as `NaN`, infinity, `undefined`, sparse arrays, accessors, or class instances
are not states and cannot be recovered by coercion.

The model intentionally stores a complete logical snapshot as one immutable
record. A later implementation may decompose it into content-addressed roots,
provided it preserves the same refinement property.
