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
- Every record contains a valid canonical JSON system root.
- Writes may be lost before flush.
- Flushed records do not change in place.
- A candidate system root is written and flushed before head publication.
- `SystemHead` uses two independently checksummed generation slots.
- Installing one slot is atomic; a torn or invalid slot is ignored.
- Recovery selects the valid highest-generation slot whose root exists.
- Recovery recomputes the canonical root hash and ignores roots that are
  non-JSON, missing, corrupt, or mismatched.
- Records unreachable from the recovered head are garbage.
- An external adapter is called only after durable `DispatchStarted`.

## Publication plan

```text
WriteRecord(new SystemRoot)
FlushRecord
WriteHead(inactive slot, generation + 1, root hash, checksum)
FlushHeadAtomically
```

A crash clears all unflushed writes. For every prefix of the plan, recovery
must return either the exact logical before-state or the exact logical
after-state.

“Exact” is defined over the canonical JSON state. JavaScript-only values such
as `NaN`, infinity, `undefined`, sparse arrays, accessors, or class instances
are not states and cannot be recovered by coercion.

The model intentionally stores a complete logical snapshot as one immutable
record. A later implementation may decompose it into content-addressed roots,
provided it preserves the same refinement property.
