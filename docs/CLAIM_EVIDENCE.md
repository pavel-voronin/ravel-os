# Release claim-to-evidence map

Every headline statement in the 0.1.0 demonstration has a visible step, an
automated check, and a governing contract. Evidence is bounded to the named
scenario and toolchain.

| Claim | Visible demonstration | Automated evidence | Contract |
|---|---|---|---|
| The RV64 artifact is a bootable kernel, not a host simulation | `node demo.mjs tour`: machine-mode boot, trap, paging, U-mode, controlled finisher | `tests/kernel-transcript.test.ts`, `gate/m3-kernel.ts`, packaged QEMU tour | Project Charter surface 3 |
| User tasks cannot read or write kernel memory | Boot transcript shows separate denied load and store faults | exact negative transcript tests and QEMU assertions | explicit capability/authority mission; hardware refinement |
| Numeric handles alone do not grant authority | authorized sender delivers 42; copied handle is denied | `world-kernel-core` tests and `gate/m4-kernel.ts` | Invariants 4 and 5 |
| Actor turns are deterministic and fault-atomic | browser fuel lab and kernel state `7 + 35 = 42`; fault remains 42 | sandbox replay/fuel tests, U-mode host/kernel comparison | Invariants 1–3, 11, 12, 16 |
| Forks may compute alternatives but only one branch advances reality | browser five-stage experiment and kernel frontier line | TS↔Rust fixtures, bounded explorer, durable competing-branch test | Invariants 5–9, 15 |
| Internal results retain causal explanation | browser explanation and kernel `state 42 <- observation 35 <- parent state 7` | model demo tests and U-mode trace checks | Invariants 13 and 14 |
| Durable publication survives a declared crash without a hybrid state | packaged boots recover generations 1 and 3 | every prefix 0–4 in `world-durable`; TypeScript storage refinement | Invariant 17 and `STORAGE_MODEL.md` |
| A corrupt newest publication does not erase the previous valid world | documented recovery behavior | `corrupted_newest_head_falls_back_to_previous_generation` plus TS recovery tests | Invariant 17 |
| External code cannot run before durable `DispatchStarted` | boot 2 prints flush before simulated adapter | RealityBroker unit test and exact ordering transcript test | Invariant 10 |
| External uncertainty is not hidden as exactly-once success | boot 3 recovers `Ambiguous` and refuses retry | terminal-ambiguity unit test and hidden-retry transcript mutation | Project Charter non-negotiable uncertainty claim |
| Browser actor code has no ambient host authority | interactive unavailable-import, capability, and fuel denials | outer import count 0, nested sandbox matrix, uploaded-module test | Invariants 4, 11, 16 |
| Shipped files are versioned and reproducible under the declared build | `ARTIFACTS.json` in the 0.1.0 package | two builds require byte-identical manifests and verify every file digest | `ACCEPTANCE.md` demonstration release |

The single command for the packaged kernel story is:

```text
node demo.mjs tour
```

The browser surface is:

```text
node demo.mjs web
```

The source-tree release verification is:

```text
npm run gate:m7
```

None of these commands is an independent audit or global proof.
