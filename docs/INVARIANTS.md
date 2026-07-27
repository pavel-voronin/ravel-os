# v0 invariants

1. Only a committed `step_actor` changes durable actor state.
2. Evaluation with byte-identical `TurnContext` produces the same result.
3. A rejected command leaves semantic state byte-identical.
4. World capabilities cannot be forged or strengthened by an actor turn.
5. A fork rebinds capabilities to an isolated child authority domain.
6. Delivering an observation does not advance an external frontier.
7. Each `(domain, frontier position)` has at most one claim.
8. A successful claim advances the domain and winning world together.
9. Frontier positions never decrease or become reusable.
10. A real adapter is never called before durable `DispatchStarted`.
11. An actor fault cannot be selected by an external caller.
12. A fault consumes its envelope into dead letters and installs no partial delta.
13. Every message, intent, state version, capability, and claim has recorded origin.
14. Provenance ends at recorded external evidence or an explicit unknown boundary.
15. Forked worlds share immutable values but never mutable container identity.
16. No host clock, filesystem, network, environment, or entropy enters evaluation.
17. Recovery refines a logical transition: it exposes either the before-state or
    the complete after-state.

The model checks structural invariants after every applied transition. The
durability explorer checks invariant 17 after every publication prefix.
