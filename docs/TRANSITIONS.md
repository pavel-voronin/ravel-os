# Logical transitions

`apply(SystemState, Command)` is a pure, atomic semantic operation. It returns
either a new state plus records, or a rejection that leaves the input state
unchanged.

## Public commands

```text
create_world
create_actor

append_observation
deliver_observation

step_actor
fork_world

claim_effect
mark_dispatch_started
record_effect_outcome

declare_external_evidence
```

Every public command is validated against its exact runtime variant before
dispatch. `kind` and every operand must be own enumerable data properties;
unknown, missing, inherited, accessor, or extra fields are rejected without
state change. Prototype-chain values are not commands.

Array-valued operands and evaluator inputs are read only through their own
`length` and dense own index data descriptors. Input-provided iteration and
inherited array methods do not participate in validation, traversal,
membership, authorization, or transition construction.

Canonical validation also produces the trusted snapshot used by dispatch and
evaluation. Proxy objects and other executable descriptor sources are outside
the command and evaluator domain. An invariant-invalid input `SystemState` is
rejected rather than executed or normalized.

Storage writes, flushes, crashes, and recovery are deliberately absent. They
belong to the refinement model described in `STORAGE_MODEL.md`.

## `step_actor`

The sequencer selects the first envelope of a runnable actor. The evaluator
receives a complete deterministic `TurnContext`. The public command contains
no fuel parameter. V0A's trusted sequencer supplies the fixed, versioned fuel
policy; an attempted per-turn caller override is rejected without state
change.

If `World.logicalTime` is `Number.MAX_SAFE_INTEGER`, `step_actor` returns
`LogicalTimeExhausted` before invoking the evaluator or consuming an envelope.

On success, one commit:

1. consumes the envelope;
2. installs a new actor state version;
3. appends outgoing messages;
4. applies validated capability operations;
5. appends effect intents;
6. records provenance;
7. advances logical time.

On deterministic fault, one commit:

1. consumes the envelope into dead letters;
2. installs no partial state or effects;
3. marks the actor faulted;
4. records the fault and turn;
5. optionally emits a supervisor message;
6. advances logical time.

A retry, when introduced, is a new envelope referring to the failed envelope
and fault turn.

## `claim_effect`

Preconditions:

- the intent is pending in the selected world;
- the world's cursor equals `expectedFrontier`;
- the external domain's current frontier equals `expectedFrontier`.

One logical transition creates the claim, reserves position
`expectedFrontier + 1`, advances both cursors, changes the intent to
`Reserved`, and records history.

If the matching frontier is already `Number.MAX_SAFE_INTEGER`, the transition
returns `FrontierExhausted` without constructing a claim.

## `fork_world`

The child receives an isolated copy of the source execution state and its
capabilities are rebound to the child authority domain. A copied
`Reserved`, `DispatchStarted`, or terminal intent status is historical state,
not authority over the existing external claim.

`ClaimRecord.worldId` remains the sole world permitted to advance that claim.
A fork never transfers or duplicates claim authority.

## External dispatch

```text
Pending -> Reserved                 claim_effect
Reserved -> DispatchStarted        mark_dispatch_started
DispatchStarted -> outcome         record_effect_outcome
Reserved -> CanceledBeforeDispatch future administrative transition
```

The real adapter may only be invoked after `DispatchStarted` is durably
published. Frontier positions are never reused, regardless of outcome.

Both `mark_dispatch_started` and `record_effect_outcome` require the selected
world, intent, domain, and position to match the global `ClaimRecord`. A claim
has at most one dispatch record and one terminal outcome. A non-owning fork is
rejected without changing state.
