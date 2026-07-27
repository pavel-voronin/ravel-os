# Independent V0A adversarial re-review 3

Verdict: **ADVERSARIAL RE-REVIEW FAIL**

Date received: 2026-07-27

## Identity

- Source candidate:
  `7b0b089dbe3613d5a6759b87f558a2249da325c8`
- Evidence-only child:
  `7e65d665a446e5f71862d9bae9ccfc6f11a983cd`
- Evidence child had the exact source candidate as its sole parent.
- Historical baseline:
  `d9d3e55a9d37d8176f8b6aac5ecbba095f600450`
- M1 clearance under the reviewed gate: **NO**

All three earlier independent FAIL verdicts remain unchanged.

## Blocking findings

### Proxy descriptors crossed canonical ingress

Proxy commands exposed identical visible canonical fields but supplied hidden
observation identifiers when semantic fields were read again. A Proxy
`TurnContext` exposed fuel 10 during canonicalization and fuel 0 during
evaluation, changing `Committed` into `OutOfFuel`.

This falsified I2 and I16 because executable descriptor behavior remained
outside canonical bytes.

### Duplicate references survived recovery

A higher-generation root repeated one envelope identifier in an actor inbox.
Schema, invariants, publication, and recovery accepted it, allowing the same
envelope to execute twice. Duplicate world history and actor capability
references were also accepted, and repeated execution could create
`state.id === state.previous`.

This falsified I17 and the complete identifier-relationship claim.

### Maximum semantic counters made `apply` throw

Invariant-valid maximum-safe frontier and logical-time states reached an
unsafe `+1`. `claim_effect` and `step_actor` threw after internal work instead
of returning the normative `Applied | Rejected` result.

## Confirmed repaired historical behavior

- Claim authority remains with the reserving world.
- Enumerated non-JSON scalar, array, accessor, and prototype cases are rejected.
- Caller-selected fuel is rejected; trusted fuel remains deterministic.
- All four earlier object/array prototype pairs are stable.
- Prior malformed-root, invariant-root, and head-generation cases are fixed.

The broader canonical-input and valid-root claims remained open because of the
three findings above.

## Reviewer evidence

- Clean `npm ci` and `npm run gate:v0a` passed at the exact source.
- Machine result was schema 4 with the exact SHA and clean-tree evidence.
- 36 TypeScript tests, 6 Rust tests, and WASI checking passed.
- 20/20 declared mutants were killed.
- Printed explorer bounds and four-transition crash prefixes were accurate.
- Injected failing `cargo` propagated to gate failure.
- Rust overlap remained independent and honestly narrow.
- The demo did not claim a real adapter, WebAssembly actor, or kernel.

## Required repair

1. Reject Proxy/exotic inputs and execute only a descriptor-derived snapshot.
2. Require unique inbox/history/capability references and non-self state
   lineage at execution, publication, and recovery.
3. Return deterministic exhaustion rejections before frontier or logical-time
   increment.
4. Record the normative decisions and regression evidence.

## Verdict

**ADVERSARIAL RE-REVIEW FAIL** for
`7b0b089dbe3613d5a6759b87f558a2249da325c8`.

This historical result is retained. The project owner subsequently directed
the builder to fix every concrete finding and continue M1 without another V0A
re-review; that decision does not relabel this verdict.
