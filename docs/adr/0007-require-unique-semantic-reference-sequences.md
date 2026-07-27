# ADR 0007: Require unique semantic reference sequences

Status: Proposed
Date: 2026-07-27

## Context

A durable root could repeat one envelope identifier in an actor inbox.
Recovery accepted it and the same envelope executed twice. Duplicate history
and capability references were also accepted, and the second execution could
create a state version whose identifier equaled its `previous` identifier.

## Decision

- Actor inbox, world history, actor capability identifiers, capability rights,
  and command send targets are duplicate-free sequences.
- An actor state version cannot reference its own identifier as `previous`.
- `apply` rejects an invariant-invalid input state instead of normalizing or
  executing it.
- Publication and recovery reject or skip roots that violate these rules.

## Invariants affected

- I1 and I13: one queued envelope denotes one turn and state-version lineage is
  acyclic at its immediate edge.
- I17: a recoverable `SystemState` includes unique reference sequences.

## Alternatives considered

- Silently deduplicate during recovery: rejected because it changes durable
  meaning and hides corruption.
- Permit multiset inboxes: rejected because duplicate delivery must have a
  distinct envelope identifier and provenance.

## Compatibility and migration

All states produced by valid transitions already use unique references.
Previously accepted duplicate-bearing roots become invalid and recovery falls
back to an older valid head. No released durable format requires migration.

## Required evidence

- Duplicate inbox, history, and capability-reference rejection.
- Self-referential state-version rejection.
- Higher-generation invalid-root fallback and state-preserving `apply`
  rejection.
- Duplicate command send-target rejection.

## Consequences and unresolved risks

The current state retains only the latest actor state version, so this rule
checks the immediate lineage edge rather than a complete stored lineage graph.
