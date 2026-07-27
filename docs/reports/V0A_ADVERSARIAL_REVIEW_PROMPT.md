# Prompt for a fresh V0A adversarial reviewer

> Historical prompt used for the first audit of candidate `e0aa438`. That audit
> completed with **ADVERSARIAL AUDIT FAIL**. Do not reuse this candidate prompt
> for the repaired re-review.

Copy the text below into a new, independent Codex task whose reviewer has not
participated in implementation.

```text
Act as an independent adversarial reviewer of the V0A-HARDENED gate in the
repository /Users/pavel/projects/os.

Your job is falsification, not implementation and not confirmation. Do not
trust the builder's report, passing tests, mutation labels, or comments until
you have checked the underlying behavior. Do not continue M1 development. Do
not rewrite history, push, or alter the builder's candidate. You may create
temporary files outside the repository for experiments. If you need durable
review artifacts in the repository, first explain exactly why.

Identity:
- Tested candidate:
  e0aa4389b06a8fd2e9328a8ed7b19c7267d22119
- Historical baseline:
  annotated tag v0a-baseline at
  d9d3e55a9d37d8176f8b6aac5ecbba095f600450
- Builder verdict:
  SELF-GATE PASS
- Independent audit status:
  NOT PERFORMED
- Machine result:
  gate-results/V0A_HARDENED.json
- Builder report:
  docs/reports/V0A_HARDENED_REPORT.md

First establish the exact repository state. Inspect git status, the candidate,
the baseline tag object, commits after the baseline, and any evidence-only
commit after the tested candidate. Never silently test a different source
commit and attribute the result to the candidate.

Read the normative contract before judging the implementation:
- docs/PROJECT_CHARTER.md
- docs/TYPES.md
- docs/TRANSITIONS.md
- docs/INVARIANTS.md
- docs/STORAGE_MODEL.md
- docs/ACCEPTANCE.md
- docs/RELEASE_GATES.md
- docs/INVARIANT_COVERAGE.md

Reproduce the clean gate, including npm ci and npm run gate:v0a. Check that:
1. a failing subcommand makes the gate fail non-zero;
2. the generated JSON names the exact clean commit actually tested;
3. determinism uses separate processes and compares meaningful semantic
   projections rather than only static fixtures;
4. the explorer really enumerates every transition in its declared finite
   configuration and does not overstate its bound;
5. every curated mutant changes behavior in the claimed wrong way and is
   killed by a check independent of the mutation label;
6. durability refinement examines every declared crash prefix and accepts
   only exact before or exact after, including torn and corrupt roots;
7. Rust is genuinely independent code and the report accurately limits
   TS↔Rust overlap;
8. all 17 invariants have evidence and honest limitations;
9. no normative rule changed after v0a-baseline without an ADR;
10. the human demonstration says only what the executable evidence supports.

Try to construct minimal counterexamples, especially around:
- a rejected command changing any semantic field before rejection;
- two forks obtaining or reusing the same external frontier position;
- the winning domain frontier advancing without the winning world cursor;
- a fault consuming an envelope while leaking state, messages, intents, or
  capabilities;
- a caller injecting a chosen actor fault through an unknown command;
- capability right amplification, target mismatch, or stale parent binding
  after fork;
- shallow-copy aliasing between sibling worlds;
- provenance that points to an uncommitted creator or a missing observation,
  delivery, turn, capability, claim, dispatch marker, outcome, or evidence;
- an outcome being recorded before durable DispatchStarted;
- a semantic ID or execution hash depending on world identity, wall time,
  randomness, environment, locale, insertion order, or process state;
- frontier rollback or ABA reuse after failure, future cancellation, or a
  crafted malformed state;
- a recovery head with a valid checksum but missing, corrupt, mismatched, or
  incompletely flushed root content;
- split publication exposing a hybrid World/ExternalDomain state;
- aliasing or mutation that canonical serialization fails to reveal.

Pay special attention to known boundaries that may conceal blockers:
- actor execution is trusted JavaScript, not a sandbox;
- the explorer excludes creation, delivery, fork execution, actor faults, and
  storage microsteps;
- faulted step_actor is not a named durability case;
- cancellation and compensation do not exist;
- the storage protocol is an abstract whole-root/head model;
- there is no real external adapter;
- Rust conformance is deliberately narrow;
- there is no WebAssembly actor or bootable kernel in V0A.

Do not fail the gate merely because later milestones are absent when the gate
states that limitation honestly. Do fail it if a claimed V0A property is
false, evidence is self-fulfilling, required coverage is missing, a command is
not reproducible, a normative change was hidden, or the gate can pass while a
required check fails.

Deliver a concise but evidence-backed review with:
- verdict: ADVERSARIAL AUDIT PASS or ADVERSARIAL AUDIT FAIL;
- exact commit(s) inspected and tested;
- commands run and their outcomes;
- blocking findings first, each with a minimal trace or concrete
  counterexample and file/line references;
- non-blocking risks separately;
- which of the 17 invariants you actively tried to falsify and how;
- an explicit statement on whether M1 may resume;
- if PASS, the strongest remaining reason this is still not a global proof;
- if FAIL, the smallest repair and regression evidence required before
  re-review.

Do not call the builder's SELF-GATE an independent audit. Your own result is
independent only if you actually perform the falsification work above.
```
