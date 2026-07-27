# Independent V0A adversarial audit 1

Verdict: **ADVERSARIAL AUDIT FAIL**

Date received: 2026-07-27

## Identity

- Tested candidate:
  `e0aa4389b06a8fd2e9328a8ed7b19c7267d22119`
- Evidence-only child:
  `d115260f168ccf14db4c540d56fa39135f11d1e1`
- Historical baseline:
  annotated tag `v0a-baseline` at
  `d9d3e55a9d37d8176f8b6aac5ecbba095f600450`
- Original builder result: `SELF-GATE PASS`
- Independent result: `ADVERSARIAL AUDIT FAIL`
- M1 clearance: **NO**

The independent reviewer reproduced the original gate from a clean detached
clone. It passed at the exact candidate. The reviewer also proved that a
failing Rust toolchain made the gate fail non-zero, so orchestration failure
propagation was not itself a finding.

## Blocking counterexamples

### 1. A fork reused its parent's live claim authority

Minimal trace:

1. world A reserved external claim `(D, 1)`;
2. A forked to C while the intent was `Reserved`;
3. both A and C recorded `DispatchStarted`;
4. A recorded `Succeeded` while C recorded `KnownFailure`;
5. the invariant validator accepted one claim with two contradictory outcomes.

Root cause: dispatch and outcome transitions trusted copied local intent status
without authorizing against `ClaimRecord.worldId`.

### 2. Canonical hashing conflated `NaN` and `null`

`append_observation` admitted `NaN`, while the former canonicalizer delegated
to `JSON.stringify`, which serialized it as `null`. Semantic IDs and root
hashes therefore collided. Recovery accepted a `NaN` to `null` substitution
under an unchanged root hash.

### 3. A public caller selected `OutOfFuel`

For one pre-state and increment message, ordinary `step_actor` committed while
`step_actor(..., fuel: 0)` produced `ActorTurnFaulted/OutOfFuel`.

Root cause: fuel was an optional public command field forwarded directly into
evaluation.

## Remediation mapping

| Blocker | Architecture decision | Repair commit | Added evidence |
| --- | --- | --- | --- |
| Copied claim authority | ADR 0001 | `e9e648e` | Owner guards, unique lifecycle validation, TS/Rust fixture, regressions, mutant, bounded post-claim fork subspaces |
| Non-JSON hash collision | ADR 0002 | `991de54` | Strict canonical JSON, ingress/recovery regressions, mutant, bounded invalid-value subspace |
| Caller-controlled fuel | ADR 0003 | `887258e` | Intrinsic fixed policy, public override rejection, regression, mutant, bounded fuel-policy subspace |

The three ADRs remain `Proposed` until independent re-review. Passing a new
self-gate does not change this audit's verdict.

## Non-blocking risks retained for re-review

- Capability lineage target mismatch is not yet rejected; derivation commands
  do not exist.
- Observation-to-evidence semantic binding remains structural rather than a
  complete source-authenticity proof.
- Canonical content hashes intentionally do not encode in-memory alias
  identity.
- The main explorer remains a small claim/dispatch/outcome configuration;
  focused adversarial subspaces supplement but do not globalize it.
- The external adapter and physical persistence protocol remain simulated or
  abstract.

## Required next decision

A fresh reviewer must test the repaired candidate, attempt to reconstruct all
three minimal traces, and return `ADVERSARIAL AUDIT PASS` before M1 resumes.
