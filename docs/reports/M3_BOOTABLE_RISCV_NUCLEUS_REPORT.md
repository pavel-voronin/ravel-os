# Milestone report: M3 bootable RISC-V nucleus

Status: SELF-GATE PASS.

## Identity

- Tested source commit: `c3338e5e7b348cfd1a2bd6050b796729b2485d36`
- Date and timezone: 2026-07-28, Asia/Makassar
- Builder: primary development agent
- Independent audit: not performed
- Machine result: `gate-results/M3_BOOTABLE_RISCV_NUCLEUS.json`

## Human-readable result

M3 replaces host-process isolation claims with a real RISC-V privilege and
page-table boundary:

1. QEMU loads this repository's ELF directly, with no firmware;
2. `_start` initializes memory and enters the Rust kernel in machine mode;
3. the kernel installs its own trap vector and deterministic frame allocator;
4. two private Sv39 address spaces receive identical user virtual layouts;
5. task A enters U-mode and writes `1` to its private page;
6. task B attempts to read and write kernel text, producing the expected load
   and store page faults;
7. task B resumes and writes `2` through the same user virtual address;
8. the kernel verifies that the two values occupy distinct physical frames;
9. only then does it print `RWM-M3 PASS` and request controlled QEMU shutdown.

## Commands

```text
npm run demo:kernel
npm run gate:m3:kernel
npm run determinism:m3
npm run gate:m3
```

The final command must begin from the clean source candidate. It records the
exact commit, tool versions, command outputs, ELF digest, and bounded claims.

## Commands and results

| Command | Result |
| --- | --- |
| `npm ci` | PASS |
| `npm run verify` | PASS: 52 Node/TypeScript checks and 22 Rust checks |
| `npm run gate:m3:kernel` | PASS: strict lint, 4 negative host checks, and a real QEMU boot |
| `npm run determinism:m3` | PASS: 3 byte-identical fresh QEMU boots |
| `npm run demo:kernel` | PASS: complete plain-language UART transcript |

The normalized UART transcript SHA-256 was
`2fb86c4fea8166c82aaeeba01940a40aa142615a8102319762a8d263330922a0`.
The 87,992-byte release ELF SHA-256 was
`f6c9120d663602a41efaf1453f75db7463844f7bae642d338c5ae96e50e45566`.
Every Cargo invocation used the committed lock file. The gate began clean, and
the source tree remained unchanged throughout its commands.

## Implemented boundary

- freestanding RV64 ELF and explicit linker layout;
- firmware-free QEMU `virt` loading;
- UART, machine trap entry, panic/fail path, and controlled finisher;
- 4 KiB frame allocation and three-level Sv39 mappings;
- machine-to-user privilege transition;
- two user tasks with independent code, data, and stack frames;
- expected load and store page-fault recovery;
- exact transcript assertion and three-boot replay comparison.

The direct technical contract and plain-language interpretation are in
`docs/KERNEL_BOOT.md`.

## Architecture impact

No normative logical transition, numbered invariant, or storage-publication
rule changed. M3 adds a lower hardware isolation layer. UART output and the
QEMU finisher occur outside reversible world computation and are not accepted
as semantic actor inputs. No ADR is required.

## Honest limitations

- This is a single-core machine-mode nucleus, not yet the M4 capability
  microkernel.
- Tasks are fixed test programs and run sequentially.
- There is no timer, scheduler, IPC, capability table, supervisor-mode split,
  driver model, user actor runtime, persistence, or RealityBroker.
- Frames and address-space structures are not reclaimed.
- The evidence uses the declared QEMU `virt` and Rust toolchain only.
- A self-gate is builder evidence, not an independent audit or global proof.

## Next implementation milestone

M4 introduces capability-controlled frames, address spaces, tasks, and
endpoints; deterministic scheduling; synchronous IPC; explicit authority
denial; attenuation; transfer; deletion; and bounded revocation.

## Verdict

`SELF-GATE PASS`. The exact clean source candidate meets the declared M3 exit
contract: it boots a freestanding ELF without firmware, enters two isolated
U-mode tasks, receives hardware faults for forbidden kernel reads and writes,
preserves distinct physical state behind equal user virtual addresses,
replays the UART transcript byte-identically, and shuts QEMU down through an
explicit pass result. This is builder evidence, not an independent audit or
global proof.
