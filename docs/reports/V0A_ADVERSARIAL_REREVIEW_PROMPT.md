# Prompt for the repaired V0A adversarial re-review

> Historical prompt used for the first re-review of candidate `29be2f4`.
> That re-review returned `ADVERSARIAL RE-REVIEW FAIL`. Use
> `V0A_ADVERSARIAL_REREVIEW_2_PROMPT.md` for the current candidate.

Copy the text below into a new independent Codex task. The reviewer must not be
the builder and should not inherit assumptions from this development thread.

```text
Act as a fresh independent adversarial reviewer of the repaired V0A-HARDENED
candidate in /Users/pavel/projects/os.

Your job is falsification, not implementation and not confirmation. Do not
continue M1. Do not trust the builder's new SELF-GATE PASS, ADRs, mutations, or
report until you inspect the actual behavior. Do not rewrite history, push, or
alter the source candidate.

Identity:
- Repaired tested source candidate:
  29be2f4fb6999f014fc3e11c0f894abfcd612085
- Historical baseline:
  annotated tag v0a-baseline at
  d9d3e55a9d37d8176f8b6aac5ecbba095f600450
- Original failed candidate:
  e0aa4389b06a8fd2e9328a8ed7b19c7267d22119
- First independent audit:
  ADVERSARIAL AUDIT FAIL
- Repaired builder result:
  SELF-GATE PASS
- Repaired independent re-review:
  NOT PERFORMED

The current branch may contain a later evidence-only commit with the report,
prompt, and machine result. Never attribute testing of that later commit to
the source candidate. Inspect its parent relationship and use a temporary
clean local clone or equivalent isolated checkout at exactly 29be2f4 for
reproduction.

Read first:
- docs/reports/V0A_ADVERSARIAL_AUDIT_1.md
- docs/reports/V0A_HARDENED_REPORT.md
- docs/adr/0001-claim-authority-remains-with-reserving-world.md
- docs/adr/0002-restrict-durable-values-to-canonical-json.md
- docs/adr/0003-make-turn-fuel-a-trusted-runtime-policy.md
- docs/PROJECT_CHARTER.md
- docs/TYPES.md
- docs/TRANSITIONS.md
- docs/INVARIANTS.md
- docs/STORAGE_MODEL.md
- docs/ACCEPTANCE.md
- docs/RELEASE_GATES.md
- docs/INVARIANT_COVERAGE.md

Reproduce npm ci and npm run gate:v0a from the exact clean candidate. Verify
that gate-results/V0A_HARDENED.json has schemaVersion 2, SELF-GATE PASS,
cleanAtStart true, independentAudit false, and the exact candidate SHA.
Independently check failure propagation rather than assuming it from the first
audit.

The first audit found three blockers. Reconstruct and attack each one instead
of merely running its named regression.

BLOCKER 1 — fork reused claim authority

Try at least these traces:
1. A claims (D, 1), forks to C, and C attempts mark_dispatch_started.
2. A begins dispatch, forks to C, and C attempts every terminal outcome.
3. A and C attempt contradictory terminal evidence/history for one claim.
4. Forge mismatched world, intent, domain, and position references separately.
5. Repeat the post-claim child authorization scenario in the independent Rust
   implementation and compare it with the shared fixture.

For every rejection, verify byte-identical semantic pre/post state. Check that
copied Reserved/DispatchStarted status is inert rather than a hidden authority
token, that only ClaimRecord.worldId can progress the lifecycle, and that one
claim cannot accumulate duplicate DispatchStarted or terminal outcomes.

BLOCKER 2 — NaN/null canonical collision

Attack command ingress, semanticId/hashValue, invariant checking, storage
publication, and recovery with:
- NaN and both infinities;
- undefined in objects and arrays;
- sparse arrays;
- bigint, symbol, function;
- cycles and repeated references;
- Date/class/null-prototype objects;
- accessors, non-enumerable members, symbol keys, and array side properties;
- negative zero, unusual Unicode strings, numeric key ordering, and deeply
  nested structures.

Determine whether every accepted value has one documented canonical JSON
meaning. Confirm NaN cannot collide with null because NaN is rejected, not
coerced. Try a higher-generation valid-checksum head pointing to malformed,
missing, mismatched, unflushed, and non-JSON roots. Unexpected canonicalizer
exceptions must not be silently treated as ordinary corruption.

The ADR explicitly treats -0 and +0 as the same JSON number and does not hash
alias identity. Judge implementation against that declared logical domain,
while reporting any way those choices violate another numbered invariant.

BLOCKER 3 — caller selected OutOfFuel

From one pre-state and one increment message:
1. run ordinary step_actor and confirm commit;
2. inject fuel: 0 at runtime and confirm rejection without actor evaluation or
   state change;
3. inspect the public TypeScript command and ActorDefinition shapes for other
   caller fuel channels;
4. confirm trusted V0_ACTOR_TURN_FUEL still produces deterministic OutOfFuel
   for a sufficiently expensive message;
5. search history, configuration, fixtures, demo, and foreign overlap for a
   hidden per-turn override or ambient fuel input.

Review whether ADR 0003 genuinely places fuel on the trusted side of the
boundary rather than merely renaming a caller-controlled field.

Also adversarially inspect the gate machinery:
- determinism must use separate processes and meaningful projections;
- all 15 mutants must represent the claimed wrong behavior and be killed by
  checks that do not trust their labels;
- the main explorer and three focused subspaces must enumerate exactly their
  declared finite command spaces and bounds;
- durability must examine every declared crash prefix and only accept exact
  canonical before/after;
- Rust must remain independent code and the overlap statement must be exact;
- all 17 invariant entries and the three normative ADR diffs must be honest;
- the human demo must not imply a real adapter or kernel.

Known non-blocking risks from audit 1 deserve renewed judgment:
- capability child/parent target mismatch;
- observation-to-evidence semantic rebinding;
- alias identity outside canonical JSON;
- absence of cancellation/compensation;
- trusted TypeScript evaluator;
- abstract whole-root/head storage;
- no real adapter, WebAssembly actor, or kernel.

Do not fail V0A merely because a later milestone is honestly absent. Do fail
it if a repaired property is false, the self-gate can pass while required
evidence fails, an ADR hides an incompatible semantic change, or a known risk
already violates the current V0A contract.

Deliver:
- verdict: ADVERSARIAL RE-REVIEW PASS or ADVERSARIAL RE-REVIEW FAIL;
- exact source and evidence commits inspected;
- commands and outcomes;
- blocking findings first, each with a minimal trace and file/line references;
- explicit disposition of all three original blockers;
- explicit disposition of ADR 0001, ADR 0002, and ADR 0003;
- invariants actively falsified and how;
- non-blocking risks separately;
- whether M1 may resume.

If PASS, state the strongest remaining reason this is not a global proof. If
FAIL, state the smallest repair and regression evidence required before
another review.

Do not relabel audit 1. It remains FAIL even if this repaired candidate passes.
```
