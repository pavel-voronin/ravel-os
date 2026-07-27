# Architecture decision records

Create a separate ADR before changing an architectural invariant or normative
storage/transition rule.

Filename:

```text
NNNN-short-decision-title.md
```

Required structure:

```text
# ADR NNNN: Title

Status: Proposed | Accepted | Superseded
Date: YYYY-MM-DD

## Context
## Decision
## Invariants affected
## Alternatives considered
## Compatibility and migration
## Required evidence
## Consequences and unresolved risks
```

An ADR cannot declare itself accepted merely because its implementation
passes. Acceptance requires review of the normative diff and the evidence
listed in the ADR.
