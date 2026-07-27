# Milestone report: M4 capability microkernel

Status: SELF-GATE PASS.

## Identity

- Tested source commit: `e171c2499d48d6cf545c12cf450bf4301fc0894d`
- Date and timezone: 2026-07-28, Asia/Makassar
- Builder: primary development agent
- Independent audit: not performed
- Machine result: `gate-results/M4_CAPABILITY_MICROKERNEL.json`

## Human-readable result

M4 preserves the M3 hardware-isolation scenario and adds authority-controlled
kernel interaction:

1. fixed kernel tables represent frame, address-space, task, endpoint, and IRQ
   objects;
2. endpoint root authority is attenuated and transferred into separate task
   tables without amplifying rights;
3. a receiver enters U-mode and blocks at a synchronous endpoint;
4. a sender with `SEND` authority enters U-mode and delivers message `42`;
5. the receiver is deterministically selected again and accepts `42`;
6. an intruder copies the sender's raw handle number but receives capability
   denied because its own table has no such entry;
7. an undersized revocation budget changes nothing;
8. the exact sufficient budget removes all four active descendants;
9. only the complete success path reaches `RWM-M4 PASS`.

## Commands

```text
npm run demo:kernel
npm run gate:m4:kernel
npm run determinism:m4
npm run gate:m4
```

The final command must begin from the clean source candidate. It records exact
tool versions, commit, command outputs, release ELF digest, and bounded claims.

## Commands and results

| Command | Result |
| --- | --- |
| `npm ci` | PASS |
| `npm run verify` | PASS: 53 Node/TypeScript checks and 28 Rust checks |
| `npm run gate:m4:kernel` | PASS: strict lint, 6 capability tests, 5 host checks, and QEMU |
| `npm run determinism:m4` | PASS: 3 byte-identical fresh QEMU boots |
| `npm run demo:kernel` | PASS: complete cumulative M4 transcript |

The normalized UART transcript SHA-256 was
`80472fbcda030943b8d890ee45dadae9834291283cbdc133bfa4a1e2a591aba3`.
The 110,008-byte release ELF SHA-256 was
`cf0185d552bef00fdae73dde30f0429c689b1b52fecb4134e71231dcaff68357`.
Every Cargo invocation used the committed lock file. The gate began clean, and
the source tree remained unchanged throughout its commands.

## Implemented boundary

- `no_std` fixed-capacity capability and derivation tables;
- generation-checked task-local handles;
- object-kind/right compatibility checks;
- subset-only attenuation and cross-task transfer;
- deletion with stale-handle invalidation;
- preflighted atomic bounded descendant revocation;
- U-mode send/receive/exit syscalls;
- one synchronous endpoint rendezvous;
- deterministic cooperative scheduling across isolated address spaces;
- a real authorized IPC path and a real copied-handle denial in QEMU.

The exact contract and limitations are in `docs/CAPABILITY_KERNEL.md`.

## Architecture impact

No normative world transition, numbered invariant, or storage-publication rule
changed. M4 realizes the existing non-forgeability and non-amplification
requirements at the kernel boundary. Syscalls remain internal reversible
coordination; no external adapter is called and no irreversible effect is
committed. No ADR is required.

## Honest limitations

- Fixed demonstration programs use cooperative activations rather than
  arbitrary saved user contexts or timer preemption.
- Capability-management operations are kernel-internal in this slice.
- One unbuffered endpoint is exercised; general IPC and reply capabilities are
  absent.
- IRQ is represented but not dispatched.
- Tables and derivation nodes are fixed-size and unreclaimed.
- This remains QEMU/toolchain-specific builder evidence, not an independent
  audit or global proof.

## Next implementation milestone

M5 moves the portable world runtime into user space above kernel IPC:
mailboxes, deterministic actor scheduling, atomic turns, supervisor faults,
in-memory immutable versions, causal provenance, fork, and the original M0
frontier scenario.

## Verdict

`SELF-GATE PASS`. The exact clean source candidate preserves M3 memory
isolation and meets the declared M4 exit contract: task-local typed
capabilities authorize one synchronous endpoint message, an otherwise
identical U-mode task passing the same raw handle is denied, derivation cannot
amplify rights, deletion invalidates stale handles, bounded revocation is
atomic, and the cooperative schedule replays byte-identically. This is builder
evidence, not an independent audit or global proof.
