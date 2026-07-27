# Prompt for the third repaired V0A adversarial re-review

Copy the text below into a new independent Codex task. The reviewer must not be
the builder and should not inherit assumptions from this development thread.

```text
Act as a fresh independent adversarial reviewer of the third repaired
V0A-HARDENED candidate in /Users/pavel/projects/os.

Your job is falsification, not implementation or confirmation. Do not continue
M1. Do not trust the builder's SELF-GATE PASS, ADRs, descriptor helpers,
schemas, mutants, or report until you inspect actual behavior. Do not rewrite
history, push, or alter the source candidate.

Identity:
- Third repaired tested source candidate:
  7b0b089dbe3613d5a6759b87f558a2249da325c8
- Historical baseline:
  annotated tag v0a-baseline at
  d9d3e55a9d37d8176f8b6aac5ecbba095f600450
- Original failed candidate:
  e0aa4389b06a8fd2e9328a8ed7b19c7267d22119
- First repaired candidate:
  29be2f4fb6999f014fc3e11c0f894abfcd612085
- Second repaired candidate:
  ef01d642473259000cd9044c4211bc5745b6e62e
- First independent audit: ADVERSARIAL AUDIT FAIL
- First independent re-review: ADVERSARIAL RE-REVIEW FAIL
- Second independent re-review: ADVERSARIAL RE-REVIEW FAIL
- Current builder result: SELF-GATE PASS
- Independent review of current candidate: NOT PERFORMED

The current branch may contain a later evidence-only child commit with the
report, prompt, and machine result. Never attribute testing of that later
commit to the source candidate. Inspect its parent relationship and reproduce
from a temporary clean clone or equivalent isolated checkout at exactly
7b0b089dbe3613d5a6759b87f558a2249da325c8.

Read first:
- docs/reports/V0A_ADVERSARIAL_AUDIT_1.md
- docs/reports/V0A_ADVERSARIAL_REREVIEW_1.md
- docs/reports/V0A_ADVERSARIAL_REREVIEW_2.md
- docs/reports/V0A_HARDENED_REPORT.md
- docs/adr/0001-claim-authority-remains-with-reserving-world.md
- docs/adr/0002-restrict-durable-values-to-canonical-json.md
- docs/adr/0003-make-turn-fuel-a-trusted-runtime-policy.md
- docs/adr/0004-semantic-reads-use-own-json-properties.md
- docs/adr/0005-validate-runtime-storage-schemas.md
- docs/TYPES.md
- docs/TRANSITIONS.md
- docs/INVARIANTS.md
- docs/STORAGE_MODEL.md
- docs/ACCEPTANCE.md
- docs/RELEASE_GATES.md
- docs/INVARIANT_COVERAGE.md

Run npm ci and npm run gate:v0a from the exact clean candidate. Verify that
gate-results/V0A_HARDENED.json has schemaVersion 4, SELF-GATE PASS,
cleanAtStart true, dirtyOverrideUsed false, independentAudit false, and the
exact candidate SHA. Independently check failure propagation.

Reconstruct and attack all five historical blockers. Do not merely run their
named regressions.

BLOCKER 1 — fork reused claim authority

Try post-reservation and post-DispatchStarted forks. Attempt dispatch and all
three outcomes from owner, child, sibling, and forged world/intent/domain/
position combinations. Check byte-identical rejection, uniqueness of dispatch
and outcome records, provenance, mutable-container isolation, and the exact
independent Rust overlap.

BLOCKER 2 — non-JSON hashing and runtime domain

Attack command ingress, semantic IDs/hashes, invariants, publication, and
recovery with non-finite numbers, negative zero, undefined, sparse arrays,
bigint, symbols, functions, cycles, repeated references, deep nesting, class
instances, null prototypes, accessors, non-enumerable members, symbols, array
side properties, Unicode keys, numeric keys, and decimal spellings.

Confirm that every accepted value has one documented meaning and invalid
values are rejected, not coerced. Judge alias identity and +/-0 against the
declared logical domain. Unexpected implementation failures must not be
silently classified as ordinary corruption.

BLOCKER 3 — caller selected OutOfFuel

From one pre-state and increment message:
1. ordinary step_actor must commit;
2. caller-injected fuel: 0 must reject without evaluation or mutation;
3. inspect commands, actor definitions, history, configuration, fixtures,
   demo, and overlap for another caller fuel channel;
4. trusted V0_ACTOR_TURN_FUEL must still produce deterministic OutOfFuel for
   work above the bound.

BLOCKER 4 — byte-identical semantics used inherited prototype behavior

Rebuild all four exact trace pairs:
1. TurnContext payload {amount: 1}, no own kind, clean and with non-enumerable
   Object.prototype.kind = "increment".
2. Public object with worldId/actorId but no own kind, clean and with
   Object.prototype.kind = "step_actor".
3. create_actor with sendTargets ["missing-target"], clean and with a custom
   inherited Symbol.iterator yielding no elements.
4. Valid EffectPort/SubmitIntent TurnContext, clean and with the rights array
   inheriting includes() => false.

Record canonical bytes and complete results for both sides. The last review
observed 277 byte-identical command bytes changing Rejected to Applied and 772
byte-identical evaluator bytes changing Committed to Fault.

Then inspect every array/object semantic read in model/, durability/, and
demo/. Attack inherited iterators and map/includes/find/every/forEach/some/
filter/sort/join/at behavior; inherited indexes; sparse and accessor indexes;
non-writable length; extra array properties; nested arrays; record-map
identifiers named __proto__, constructor, and toString; and ambient enumerable
or non-enumerable prototype fields.

Determine whether accepted dense arrays are read exclusively through own
length/index data descriptors and whether changing only a prototype can still
change validation, authorization, hashing, transition output, recovery, or
demo semantics.

BLOCKER 5 — malformed or invariant-invalid publication/recovery roots

Rebuild the prior traces for state {}, array-backed maps, frontier 99 without
a claim, malformed heads, hash/root mismatches, higher invalid fallback, no
valid candidate, invalid before/after states, and durable-head mismatch.

Rebuild the latest exact generation trace:
1. install a valid current head at Number.MAX_SAFE_INTEGER;
2. attempt a valid before/after transition;
3. require rejection before any storage plan or BufferRoot exists;
4. prove storage remains byte-identical;
5. independently construct generation Number.MAX_SAFE_INTEGER + 1 and require
   isValidHead false;
6. attempt direct BufferHead and require rejection before buffering;
7. verify ordinary four-step plans still recover 0–3 as Before and 4 as After.

Attack generation with negative, fractional, oversized, Infinity, NaN,
accessor-backed, missing, and extra fields. Trusted publication must never
construct an invalid head. Malformed recovery candidates must be skipped
predictably, while unexpected programmer errors still propagate.

Adversarially inspect gate machinery:
- determinism must use separate processes and meaningful projections;
- all 20 mutants must instantiate the claimed wrong behavior and be killed by
  checks that do not trust labels;
- the main explorer and four focused subspaces must enumerate exactly their
  declared finite spaces and bounds;
- prototype evidence must really execute 8 evaluations forming 4 stable
  clean/polluted pairs, including both array cases;
- durability must check all crash prefixes, exact canonical before/after,
  every named invalid candidate/publication result, and exhaustion before plan;
- Rust must remain independent and the overlap statement exact;
- all 17 invariant entries and five ADRs must be honest;
- the demo must not imply a real adapter, WASM actor, or kernel.

Retain separate judgment for known non-blocking risks:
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
if a repaired property is false, required gate evidence can be bypassed, an
ADR hides incompatible behavior, accepted canonical bytes have hidden runtime
meaning, trusted publication can construct an invalid plan, or a known risk
already violates the current V0A contract.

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

Do not relabel any prior independent verdict. All three remain FAIL even if
this candidate passes.
```
