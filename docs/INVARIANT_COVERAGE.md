# Invariant coverage

This document maps every V0 invariant to evidence and known limitations. The
matrix is completed as part of Gate V0A-HARDENED.

No row implies global proof. “Bounded” means only the declared finite
configuration and maximum trace depth.

| # | Invariant | Enforcement location | Positive scenario | Minimal wrong implementation | Killing test | Explorer | Durability | Remaining limitation |
| ---: | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Only committed `step_actor` changes durable actor state | Pending gate analysis | Pending | Apply state before commit | Pending | Pending | Pending | Pending |
| 2 | Identical `TurnContext` produces identical result | Pending gate analysis | Pending | Read host time/entropy | Pending | Pending | N/A | Pending |
| 3 | Rejected command leaves state unchanged | Pending gate analysis | Pending | Mutate before returning rejection | Pending | Pending | N/A | Pending |
| 4 | Capabilities cannot be forged or strengthened | Pending gate analysis | Pending | Accept unknown or broader capability | Pending | Pending | N/A | Pending |
| 5 | Fork isolates authority domains | Pending gate analysis | Pending | Retain parent world domain | Pending | Pending | Pending | Pending |
| 6 | Observation delivery does not advance frontier | Pending gate analysis | Pending | Increment frontier on delivery | Pending | Pending | N/A | Pending |
| 7 | One claim per domain/frontier position | Pending gate analysis | Pending | Let both branches claim | Pending | Pending | Pending | Pending |
| 8 | Claim advances domain and winning world together | Pending gate analysis | Pending | Leave world cursor stale | Pending | Pending | Pending | Pending |
| 9 | Frontier never decreases or becomes reusable | Pending gate analysis | Pending | Roll back frontier after failure | Pending | Pending | Pending | Pending |
| 10 | Adapter call follows durable `DispatchStarted` | Pending gate analysis | Pending | Dispatch from `Reserved` | Pending | Pending | Pending | Pending |
| 11 | Caller cannot choose actor fault | Pending gate analysis | Pending | Public `commit_fault` command | Pending | Pending | N/A | Pending |
| 12 | Fault consumes envelope and applies no partial delta | Pending gate analysis | Pending | Apply state then record fault | Pending | Pending | Pending | Pending |
| 13 | Durable entities have recorded origin | Pending gate analysis | Pending | Drop observation/delivery edge | Pending | Pending | Pending | Pending |
| 14 | Provenance stops at evidence/unknown boundary | Pending gate analysis | Pending | Claim external truth without evidence | Pending | Pending | N/A | Pending |
| 15 | Forks share no mutable container identity | Pending gate analysis | Pending | Shallow-copy maps/arrays | Pending | Pending | N/A | Pending |
| 16 | Evaluation receives no ambient host authority | Pending gate analysis | Pending | Read host UUID/clock | Pending | Pending | N/A | Pending |
| 17 | Recovery exposes exact before or after | Pending gate analysis | Pending | Publish split roots | Pending | N/A | Pending | Pending |
