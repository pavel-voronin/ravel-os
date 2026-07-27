# Prompt for the second repaired V0A adversarial re-review

Copy the text below into a new independent Codex task. The reviewer must not be
the builder and should not inherit assumptions from this development thread.

```text
Act as a fresh independent adversarial reviewer of the second repaired
V0A-HARDENED candidate in /Users/pavel/projects/os.

Your job is falsification, not implementation or confirmation. Do not continue
M1. Do not trust the builder's SELF-GATE PASS, ADRs, schemas, mutants, or report
until you inspect actual behavior. Do not rewrite history, push, or alter the
source candidate.

Identity:
- Second repaired tested source candidate:
  ef01d642473259000cd9044c4211bc5745b6e62e
- Historical baseline:
  annotated tag v0a-baseline at
  d9d3e55a9d37d8176f8b6aac5ecbba095f600450
- Original failed candidate:
  e0aa4389b06a8fd2e9328a8ed7b19c7267d22119
- First repaired candidate:
  29be2f4fb6999f014fc3e11c0f894abfcd612085
- First independent audit: ADVERSARIAL AUDIT FAIL
- First independent re-review: ADVERSARIAL RE-REVIEW FAIL
- Current builder result: SELF-GATE PASS
- Independent review of current candidate: NOT PERFORMED

The current branch may contain a later evidence-only child commit with the
report, prompt, and machine result. Never attribute testing of that later
commit to the source candidate. Inspect its parent relationship and reproduce
from a temporary clean clone or equivalent isolated checkout at exactly
ef01d642473259000cd9044c4211bc5745b6e62e.

Read first:
- docs/reports/V0A_ADVERSARIAL_AUDIT_1.md
- docs/reports/V0A_ADVERSARIAL_REREVIEW_1.md
- docs/reports/V0A_HARDENED_REPORT.md
- docs/adr/0001-claim-authority-remains-with-reserving-world.md
- docs/adr/0002-restrict-durable-values-to-canonical-json.md
- docs/adr/0003-make-turn-fuel-a-trusted-runtime-policy.md
- docs/adr/0004-semantic-reads-use-own-json-properties.md
- docs/adr/0005-validate-runtime-storage-schemas.md
- docs/PROJECT_CHARTER.md
- docs/TYPES.md
- docs/TRANSITIONS.md
- docs/INVARIANTS.md
- docs/STORAGE_MODEL.md
- docs/ACCEPTANCE.md
- docs/RELEASE_GATES.md
- docs/INVARIANT_COVERAGE.md

Run npm ci and npm run gate:v0a from the exact clean candidate. Verify that
gate-results/V0A_HARDENED.json has schemaVersion 3, SELF-GATE PASS,
cleanAtStart true, independentAudit false, and the exact candidate SHA.
Independently check failure propagation.

Reconstruct and attack all five historical blockers. Do not merely run their
named regressions.

BLOCKER 1 — fork reused claim authority

Try at least:
1. A claims (D, 1), forks to C, and C calls mark_dispatch_started.
2. A starts dispatch, forks to C, and C attempts all terminal outcomes.
3. A and C attempt contradictory terminal evidence/history for one claim.
4. Forge mismatched world, intent, domain, and position separately.
5. Repeat post-claim authorization in independent Rust code.

For every rejection, compare byte-identical semantic pre/post state. Check
that copied status is inert, only ClaimRecord.worldId progresses the lifecycle,
and one claim cannot accumulate duplicate dispatch or terminal outcomes.

BLOCKER 2 — non-JSON hashing and runtime domain

Attack command ingress, semanticId/hashValue, invariant checking, storage
publication, and recovery with:
- NaN, infinities, and negative zero;
- undefined, sparse arrays, bigint, symbol, and function;
- cycles, repeated references, and deeply nested structures;
- Date, class, and null-prototype objects;
- accessors, non-enumerable members, symbol keys, and array side properties;
- unusual Unicode strings, numeric key ordering, and decimal spellings.

Confirm that accepted values have one documented meaning and that non-JSON
values are rejected rather than coerced. Judge alias identity and +/-0 against
the declared logical domain. Unexpected implementation exceptions must not be
silently classified as ordinary corruption.

BLOCKER 3 — caller selected OutOfFuel

From one pre-state and increment message:
1. ordinary step_actor must commit;
2. runtime-injected fuel: 0 must reject without evaluation or state change;
3. inspect command, ActorDefinition, history, configuration, fixtures, demo,
   and overlap for another caller fuel channel;
4. trusted V0_ACTOR_TURN_FUEL must still give deterministic OutOfFuel for work
   above its bound.

BLOCKER 4 — byte-identical semantics used inherited prototype properties

Rebuild both exact traces:
1. TurnContext payload {amount: 1}, no own kind, before and after installing a
   non-enumerable Object.prototype.kind = "increment".
2. Public command with worldId/actorId but no own kind, before and after
   Object.prototype.kind = "step_actor".

Record canonical bytes and complete results on both sides. Then broaden the
attack:
- inherit amount, cost, payload, targetActorId, message, counter, fuel,
  capability target fields, rights, IDs, and command operands separately;
- use accessors and non-enumerable own properties;
- use __proto__, constructor, toString, and other prototype names as world,
  domain, actor, observation, and referenced record IDs;
- pollute Object.prototype with enumerable and non-enumerable fields;
- inspect every new ordinary property read in model/, durability/, and demo/
  that might cross a semantic boundary.

Determine whether only own enumerable data properties can affect meaning and
whether a byte-identical accepted input can still change result under ambient
prototype changes.

BLOCKER 5 — malformed or invariant-invalid publication/recovery roots

Rebuild all four exact traces:
1. higher valid checksum/content-hash head for state {};
2. array-backed top-level and nested map fields;
3. frontier 99 without a matching claim, both as publication after-state and
   as a higher recovery candidate;
4. missing-field, accessor-backed, negative, fractional, oversized, infinity,
   and NaN head generations.

Then attack the complete runtime schemas:
- missing and extra fields at every SystemState nested variant;
- mismatched map key versus embedded id;
- wrong discriminants, counter types, arrays versus records, and duplicate IDs;
- malformed SystemRootRecord hash/state fields;
- root key, record.hash, head.rootHash, and recomputed content hash mismatches;
- higher invalid candidate with a lower valid fallback;
- no remaining valid candidate;
- buildTransitionPlan with an invalid before-state, invalid after-state, and a
  valid before-state that does not match the recovered durable head.

Malformed candidates must be skipped predictably; trusted publication must fail
before storage microsteps. Unexpected programmer errors should still propagate
rather than being hidden by a catch-all corruption path.

Adversarially inspect gate machinery:
- determinism must use separate processes and meaningful projections;
- all 18 mutants must instantiate their claimed wrong behavior and be killed by
  checks that do not trust labels;
- the main explorer and four focused subspaces must enumerate exactly their
  declared finite spaces and bounds;
- durability must check all declared crash prefixes and exact canonical
  before/after plus every named invalid candidate/publication result;
- Rust must remain independent and the overlap statement must be exact;
- all 17 invariant entries and five normative ADR diffs must be honest;
- the demo must not imply a real adapter, WASM actor, or kernel.

Known non-blocking risks deserve renewed judgment:
- capability child/parent target mismatch;
- weak observation-to-evidence binding;
- canonical hashes omit alias identity;
- no cancellation/compensation;
- trusted TypeScript evaluator;
- abstract whole-root/head storage;
- no real adapter, WebAssembly actor, or kernel;
- unspecified deep-nesting bound and possible RangeError;
- general TS/Rust canonicalization disagreement outside declared fixtures.

Do not fail V0A merely because a later milestone is honestly absent. Do fail it
if a repaired property is false, the self-gate can pass while required evidence
fails, an ADR hides an incompatible change, schema validation is incomplete,
or a known risk already violates the current V0A contract.

Deliver:
- verdict: ADVERSARIAL RE-REVIEW PASS or ADVERSARIAL RE-REVIEW FAIL;
- exact source and evidence commits inspected;
- commands and outcomes;
- blocking findings first, with minimal traces and file/line references;
- explicit disposition of all five historical blockers;
- explicit disposition of ADR 0001 through ADR 0005;
- invariants actively falsified and how;
- non-blocking risks separately;
- whether M1 may resume.

If PASS, state the strongest remaining reason this is not a global proof. If
FAIL, state the smallest repair and regression evidence required before another
review.

Do not relabel either prior independent verdict. Both remain FAIL even if this
candidate passes.
```
