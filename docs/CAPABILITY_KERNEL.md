# M4 capability-kernel contract

M4 changes the kernel's access rule from “a task supplied the right-looking
number” to “the current task owns a typed capability with the required right.”
The rule is enforced inside the RV64 syscall trap, after the CPU has crossed
from user mode into the kernel.

## Run the demonstration

Use the same prerequisites as `docs/KERNEL_BOOT.md`, then run:

```text
npm ci
npm run demo:kernel
```

The cumulative demonstration first repeats all M3 memory-isolation checks and
then prints the M4 authority scenario:

```text
[scheduler] receiver blocked at endpoint rendezvous
[ipc] endpoint capability authorized sender message 42
[ipc] receiver resumed in U-mode and accepted message 42
[capability] copied raw handle denied in another task: PASS
```

In plain language:

1. a receiver owns `RECEIVE` authority for endpoint 42;
2. it calls receive before a sender exists, so the kernel marks it waiting;
3. a sender owns a separate `SEND` capability for the same endpoint;
4. its syscall resolves the handle in the sender's table and delivers `42`
   only because the receiver is already waiting;
5. the deterministic scheduler activates the receiver again with that
   message;
6. an intruder passes the sender's exact raw handle value, but lookup occurs in
   the intruder's empty table, so the syscall returns capability denied.

The handle number is not a password. It contains a table slot and generation.
Its meaning is always relative to the current task. Deleting an entry advances
the generation, preventing an old handle from silently naming a later entry
that reuses the slot.

## Kernel objects and rights

The fixed-capacity `world-kernel-core` represents five object kinds:

| Object kind | M4 rights |
| --- | --- |
| Frame | `READ`, `WRITE`, `MAP`, `CONTROL` |
| Address space | `MAP`, `CONTROL` |
| Task | `CONTROL` |
| Endpoint | `SEND`, `RECEIVE`, `CONTROL` |
| IRQ | `ACK_IRQ`, `CONTROL` |

A capability binds one object identity, object kind, rights bitset, and
derivation node. Object-incompatible rights are rejected. Authorization checks
both kind and every required right.

M4 uses arrays with fixed declared limits:

- 8 task tables;
- 8 active slots per task;
- 64 persistent derivation nodes.

There is no heap allocation, hash-table iteration order, clock, entropy, UUID,
environment, filesystem, or network in this authority mechanism.

## Authority operations

Attenuation creates a child capability only when its rights are a subset of
the parent. Transfer delegates such a child into another task's table and
applies the same subset rule. Neither operation can manufacture a right.

Deletion removes one table entry and invalidates its generation-checked
handle. Derivation lineage remains available so deleting an intermediate
handle cannot hide its descendants from later revocation.

Revocation is explicitly bounded:

1. scan the fixed tables and count every live descendant;
2. if the count exceeds the caller's budget, return
   `RevocationBudgetExceeded` without mutation;
3. otherwise scan in deterministic task/slot order and remove exactly those
   descendants.

The QEMU demonstration creates four live endpoint descendants. Budget 3
changes nothing and leaves the sender authorized; budget 4 removes all four
and makes the sender handle invalid.

## Scheduling and IPC

M4 has a single-hart cooperative scheduler for the demonstration. It always
selects the first runnable task in a fixed array and produces this activation
order:

```text
receiver(block) -> sender -> receiver -> intruder
```

The endpoint is a synchronous rendezvous, not a queue: this slice accepts a
send only while the receiver is waiting. Capability lookup happens on both
the receive and send syscall paths.

Each task has its own Sv39 root, code frame, data frame, and stack frame. The
M3 load/store page-fault checks run before the IPC scenario, and the M4
receiver, sender, and intruder also execute in separate address spaces.

## Automated evidence

```text
npm run gate:m4:kernel
npm run determinism:m4
npm run gate:m4
```

The kernel gate requires:

- strict formatting and warning-free Clippy for both kernel crates;
- six direct capability tests;
- five positive/negative transcript-recognition tests;
- a release RV64 build and real QEMU boot;
- the complete cumulative M4 transcript.

The determinism command compares three fresh QEMU virtual machines byte for
byte. The complete self-gate additionally reruns all TypeScript, Rust,
WebAssembly, M3 isolation, and M4 authority regressions and writes
`gate-results/M4_CAPABILITY_MICROKERNEL.json`.

## Deliberate limitations

- tasks are fixed programs and the scheduler runs four cooperative
  activations;
- a blocked receiver restarts at a declared demonstration phase rather than
  restoring an arbitrary saved register context;
- there is no timer preemption, priority policy, multicore synchronization,
  general task lifecycle syscall, or userspace capability-management ABI;
- transfer, attenuation, deletion, and revocation are kernel mechanisms
  exercised by direct tests and boot setup, not yet user-invocable syscalls;
- there is one rendezvous endpoint, no buffered queues, reply capability, or
  capability transfer inside an IPC message;
- IRQ is a typed object, but no physical interrupt is dispatched;
- fixed tables and lineage are not reclaimed after exhaustion.

M4 therefore establishes a small, testable authority boundary and not a
general-purpose seL4-like kernel. It is bounded builder evidence, not an
independent audit or global proof. M5 will place the reversible world runtime
above this kernel boundary.
