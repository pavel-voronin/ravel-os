# M5 world runtime above kernel IPC

M5 places a small Rust world machine in an isolated RISC-V user page. It is
not called by the kernel as a trusted library: the kernel copies its `.user`
code into a task address space, enters it with `mret`, and receives control
back only through syscalls.

Run:

```text
npm run demo:kernel
```

After the cumulative M3/M4 checks, the visible M5 sequence is:

```text
[mailbox] U-mode world runtime blocked awaiting one observation
[mailbox] capability IPC delivered explicit observation 35
[turn] atomic Rust actor turn committed state 7 + 35 = 42
[supervisor] faulted turn left state byte-for-byte at 42
[fork] branches A and B retained equivalent execution state 42
[frontier] branch A claimed position 1; stale branch B was denied
[intent] reversible intent 350 recorded; no external adapter called
[explain] state 42 <- observation 35 <- parent state 7
```

`world-user-runtime` is a `no_std` pure function with an explicit observation
input and fixed scalar `WorldTrace`. The host projection and U-mode execution
use that same function. An unexpected observation preserves state and creates
neither a frontier claim nor an intent.

The supervisor-fault fields contain the same before/after state. The fork
stores equal execution states but only branch A owns frontier position 1.
Intent 350 remains reversible data: M5 has no adapter and makes no external
commitment. Provenance retains parent state 7 and observation 35.

Automated commands:

```text
npm run gate:m5:kernel
npm run determinism:m5
npm run gate:m5
```

Limitations are deliberate: this is one fixed scalar scenario, one trace page,
one mailbox endpoint, and fixed cooperative phases. It is not yet the rich
M0/M2 ABI, a general actor loader, durable storage, reboot recovery, or a
RealityBroker. The gate is bounded builder evidence, not an independent audit
or global proof.
