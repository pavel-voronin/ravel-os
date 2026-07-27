# v0 invariants

1. Only a committed `step_actor` changes durable actor state.
2. Evaluation with byte-identical canonical `TurnContext` produces the same
   result, independent of inherited object properties, array iterators, or
   array methods; executable Proxy descriptors are not accepted inputs.
3. A rejected command leaves semantic state byte-identical.
4. World capabilities cannot be forged or strengthened by an actor turn.
5. A fork rebinds capabilities to an isolated child authority domain and does
   not copy authority to progress an existing external claim.
6. Delivering an observation does not advance an external frontier.
7. Each `(domain, frontier position)` has one claim authority and at most one
   dispatch and terminal outcome.
8. A successful claim advances the domain and winning world together.
9. Frontier positions never decrease, become reusable, wrap, or leave the
   safe-integer domain.
10. A real adapter is never called before the claim owner durably records the
    unique `DispatchStarted`.
11. An actor fault cannot be selected by an external caller, including through
    a per-turn fuel override.
12. A fault consumes its envelope into dead letters and installs no partial delta.
13. Every message, intent, state version, capability, claim, dispatch, and
    outcome has recorded origin. Reference sequences do not repeat one
    identifier, and a state version cannot name itself as its predecessor.
14. Provenance ends at recorded external evidence or an explicit unknown boundary.
15. Forked worlds share immutable values but never mutable container identity.
16. No host clock, filesystem, network, environment, entropy, or prototype
    chain, including inherited array behavior or Proxy traps, enters
    evaluation.
17. Publication and recovery accept only roots that satisfy the exact runtime
    `SystemState` schema and all logical invariants. Malformed heads and invalid
    roots are ignored during recovery; a recovered transition exposes either
    the before-state or the complete after-state. Generation exhaustion is
    rejected before a publication plan exists, and storage never buffers an
    invalid next head. Roots with duplicate semantic references or
    self-referential state lineage are invalid.

The model checks structural invariants after every applied transition. The
durability explorer checks invariant 17 after every publication prefix.
