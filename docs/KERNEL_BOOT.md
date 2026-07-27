# M3 RISC-V boot contract

M3 is the first repository milestone that runs behind a hardware privilege and
page-table boundary. It is deliberately a small nucleus: enough machine code
to boot, allocate memory, enter user mode, reject forbidden memory accesses,
and shut down with an unambiguous result.

## Run the demonstration

Prerequisites:

- Node.js 24 or newer;
- the Rust toolchain declared by `rust-toolchain.toml`;
- `rustup target add riscv64gc-unknown-none-elf`;
- `qemu-system-riscv64` with the `virt` machine.

From the repository root:

```text
npm ci
npm run demo:kernel
```

The command builds
`target/riscv64gc-unknown-none-elf/release/world-kernel`, loads that ELF
directly into one QEMU `virt` CPU, shows the emulated UART, verifies the entire
transcript, and requires QEMU to exit successfully.

The loader command intentionally uses:

```text
-bios none
-device loader,file=<ELF>,cpu-num=0
```

The generic loader honors the ELF entry point. There is no OpenSBI or other
firmware between QEMU reset and this kernel.

## What the visible lines mean

```text
[boot] ... entered machine mode
```

The CPU is executing this repository's `_start`, not a host simulation of a
kernel transition.

```text
[paging] two private Sv39 address spaces created
```

Both tasks see their data at virtual address `0x20000`, but their page tables
map that address to different physical frames.

```text
[isolation] task B kernel read denied by a load page fault
[isolation] task B kernel write denied by a store page fault
```

Task B deliberately executes a load and a store at the kernel's physical
base. That address is absent from its user page table. The RISC-V MMU enters
the kernel trap vector for both instructions; the kernel records the expected
faults and resumes the task. A missing fault, a wrong address, or any other
trap reaches `RWM-M3 FAIL`.

```text
[isolation] same user VA maps distinct physical frames: PASS
```

Task A writes `1` and task B writes `2` through the same virtual address. The
kernel reads the two physical frames afterward and requires both values to
remain distinct.

```text
RWM-M3 PASS
```

Only after all checks succeed does the kernel write the QEMU pass value to the
test finisher. Panics, failed assertions, unexpected traps, signals, timeouts,
stderr, non-zero exit codes, incomplete transcripts, and transcripts
containing a hidden `FAIL` are rejected by the host runner.

## Implemented machine boundary

- RV64 freestanding `no_std` binary linked at `0x80200000`;
- deterministic BSS initialization and 64 KiB kernel boot stack;
- polling 16550-compatible UART at QEMU `virt` address `0x10000000`;
- machine-mode trap entry with an explicit saved-register frame;
- monotonic 4 KiB physical frame allocator;
- three-level Sv39 page tables;
- per-task code, data, and stack mappings with user permission bits;
- machine-to-user privilege transition with `mret`;
- expected load/store page-fault recovery and user `ecall` return;
- controlled pass/fail through the QEMU `virt` test device.

PMP grants the lower privilege level access to physical memory only subject to
Sv39 translation. Kernel memory is deliberately omitted from each user page
table. Machine-mode kernel execution is not translated, so trap handling does
not depend on a user mapping of kernel code.

## Automated evidence

```text
npm run gate:m3:kernel
npm run determinism:m3
npm run gate:m3
```

The kernel gate runs strict Rust formatting and Clippy, negative transcript
tests, a release build, and one QEMU smoke boot. The determinism command boots
three fresh virtual machines and compares normalized UART bytes. The complete
self-gate also reruns repository-wide TypeScript, Rust, and WebAssembly
regressions and writes
`gate-results/M3_BOOTABLE_RISCV_NUCLEUS.json`.

## Deliberate limitations

- single hart and sequential task execution;
- machine-mode nucleus rather than the future supervisor-mode microkernel;
- no timer interrupt, preemptive scheduler, IPC, capability table, IRQ object,
  userspace runtime, or device driver beyond UART;
- fixed user program and address layout;
- monotonic allocator without frame reclamation;
- QEMU `virt` memory map rather than physical-board portability;
- no persistence or external-effect adapter.

Consequently, M3 is bounded evidence for boot and memory isolation. It is not
an independent audit, a general security proof, or the completed operating
system. M4 adds capability-controlled objects, IPC, and deterministic
scheduling without changing the project's separation between reversible
computation and irreversible external commitments.
