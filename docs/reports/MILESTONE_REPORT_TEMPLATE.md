# Milestone report: NAME

Status: SELF-GATE PASS | SELF-GATE FAIL

## Identity

- Commit:
- Baseline/tag:
- Date and timezone:
- Builder:
- Independent audit: Not performed | Link/result

## Human-readable result

Explain what visibly works and why it matters without requiring kernel or
assembly knowledge.

## Commands and results

| Command | Exit | Result artifact or summary |
| --- | ---: | --- |

## Bounded exploration

- Configuration:
- Maximum depth:
- Reachable states:
- Explored transitions:
- Rejected transitions:
- Deduplicated states:
- Invariant violations:
- Scope statement:

## Curated mutations

| Mutant | Broken rule | Killing test/check | Result |
| --- | --- | --- | --- |

## Independent oracle coverage

List exact transitions and fields compared across implementations. Separately
list transitions still checked by only one implementation.

## Durability refinement

| Transition | Crash prefixes | Allowed recoveries | Result |
| --- | ---: | --- | --- |

## Architecture changes since baseline

List ADRs, or state that no normative rule changed.

## Limitations and unresolved risks

Do not convert absence of a failing test into proof.

## Required adversarial questions

1. What incorrect implementation could the tests still miss?
2. What is checked by an independent oracle?
3. What minimal trace is currently most dangerous?
4. Which rules changed after the baseline?
5. What prevents this gate from being considered complete?

## Verdict

State SELF-GATE PASS or FAIL and why. Never label this report an independent
audit.
