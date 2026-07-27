# Durable types

The v0 model separates semantic identity from world-specific history identity.
All identifiers are deterministic strings; host UUIDs, clocks, and entropy are
not inputs.

## Runtime JSON domain

Every command, actor value, history payload, semantic identifier input, and
durable root is validated at runtime as canonical JSON:

- `null`, boolean, string, or finite number;
- a dense array of canonical JSON values, whose sequence is defined by its own
  `length` and own enumerable index data properties;
- a plain object containing only string-keyed enumerable data properties whose
  values are canonical JSON.

The model rejects non-finite numbers, `undefined`, bigint, symbol, function,
sparse arrays, cycles, accessors, non-enumerable members, array side
properties, non-plain prototypes, and JavaScript Proxy objects. Rejection
happens before semantic state changes. Canonical object keys are sorted; no
non-JSON value is silently coerced to `null` or omitted.

Only own enumerable data properties are semantic fields. Inherited properties
are never command discriminants, actor-message fields, record-map entries, or
runtime operands. Arrays are traversed by their own length/index descriptors;
inherited `Symbol.iterator`, `map`, `includes`, `find`, `every`, `forEach`, and
similar helpers are not semantic inputs. Changing an object or array prototype
therefore cannot change the meaning of byte-identical canonical JSON.

Canonical traversal produces a plain descriptor-derived snapshot. Command
dispatch and actor evaluation consume that snapshot rather than re-reading the
caller's original object.

## System

```text
SystemState
  worlds              WorldId -> World
  externalDomains     DomainId -> ExternalDomain
  observations        ObservationId -> ExternalObservation
  claims              ClaimId -> ClaimRecord
  evidence             ordered ExternalEvidence[]
  historyRecords       HistoryId -> HistoryRecord
```

`ExternalDomain.currentFrontier` is global to an effect domain.
`World.externalCursor` is the latest frontier incorporated by that world.
Several worlds may have the same cursor, but only one can claim the next
position using compare-and-swap.

`SystemState` has an exact runtime schema in addition to its TypeScript
interface. Every listed top-level field must be an own field; map positions
must be plain objects rather than arrays; every map key must equal the
embedded record identifier; nested variants have exact discriminants and
fields; and counters, logical time, generations, and frontier positions are
non-negative safe integers. A canonical JSON object with a different shape is
not a `SystemState`.

Reference sequences are sets with stable order: an actor inbox, a world's
history, and an actor's capability identifier list cannot contain duplicate
identifiers. A state-version identifier cannot equal its own `previous`
identifier.

## World-local state

```text
World
  id, parentWorld?, forkedAt?
  externalDomain, externalCursor
  logicalTime
  actors, capabilities, intents
  history[], historyHead
```

Actor state, envelopes, world capabilities, and effect intents use semantic
identifiers. A fork preserves semantic identity while rebinding world-local
capabilities to the child authority domain.

A fork may copy the visible status of an already claimed intent, but
`ClaimRecord.worldId` remains the sole authority that may progress that claim.
The copied status is historical state, not a transferable claim token.

History identifiers include the world history and therefore distinguish two
otherwise equivalent branches.

## Actor turn

```text
TurnContext
  actorCodeHash, runtimeAbiVersion
  durableState, inputEnvelope
  capabilityView
  logicalTime, prngSeed, fuel
  configuration

TurnResult
  Committed(TurnDelta)
  Fault(OutOfFuel | DeterministicFault | InvalidCapabilityOperation)
```

A fault is a result of deterministic evaluation inside `step_actor`. It is not
a public command. `fuel` comes from the trusted, versioned runtime policy and
is never supplied by the public per-turn command. In V0A that policy is the
fixed `V0_ACTOR_TURN_FUEL`; actor definitions contain no fuel override.

## External effects

```text
EffectIntent
  Pending
  Reserved
  DispatchStarted
  Succeeded | KnownFailure | Ambiguous | CanceledBeforeDispatch
```

`ClaimRecord` binds one domain position and semantic intent to the world that
reserved it. Only that world may create the unique dispatch and outcome
records for the claim.

An `ExternalObservation` records evidence outside a world. An
`InputEnvelope` records delivery of that observation into one particular
world. The same observation may be delivered to different worlds.

The external evidence log records what the system observed or attempted. It
is not asserted to be the complete state of reality.

## Hashes

- `ExecutionStateHash` covers observable world computation, excluding world
  identity, history, and the external cursor.
- `HistoryHash` covers the world's provenance records.
- `WorldHeadHash` covers both hashes plus identity, fork metadata, and cursor.

All hashes are defined only over the runtime JSON domain. A value outside that
domain is an error, never an alternate spelling of a valid value.

Runtime capability tokens and kernel CSpace slots are never hashed. Their
logical target, rights, and lineage are.
