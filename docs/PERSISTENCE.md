# M6 durable worlds and RealityBroker

M6 gives the fixed M5 world enough durable structure to survive a complete
QEMU process restart. It preserves the project boundary: deterministic world
computation creates reversible data first; an external adapter becomes
eligible only after `DispatchStarted` is itself durable.

Run:

```text
npm run demo:persistence
```

The command creates a temporary one-megabyte virtual disk and starts three
separate QEMU processes:

1. Boot 1 writes immutable generation 0, then publishes branch A as the sole
   owner of frontier position 1 in generation 1.
2. Boot 2 recovers generation 1, flushes `DispatchStarted` as generation 2,
   invokes a simulated adapter, and publishes its `Ambiguous` result as
   generation 3.
3. Boot 3 recovers generation 3 and demonstrates that uncertainty does not
   authorize an automatic retry.

No line in that story is accepted by the demo runner merely because QEMU
exits successfully. Every boot has a complete expected UART transcript;
missing recovery, reordered adapter dispatch, extra retry output, a visible
failure marker, or a nonzero emulator exit fails the check.

## On-disk protocol

`world-durable` is a `no_std` crate shared by host tests and the kernel. The
current fixed layout uses 512-byte sectors:

- sector 0: `SystemHead` slot A;
- sector 1: `SystemHead` slot B;
- sectors 8 through 63: immutable world records.

A world record contains the complete scalar durable state, an exact schema,
its generation, and zeroed reserved bytes. SHA-256 of the complete sector is
its content identity. A head contains its exact slot, generation, record
sector, root hash, and a checksum of the complete head with the checksum field
zeroed.

Publication has exactly four storage microsteps:

1. write the inactive immutable record;
2. flush the record;
3. write the inactive head slot;
4. flush the head atomically.

Recovery validates both heads independently and selects the valid highest
generation whose exact record exists, hashes correctly, decodes under the
current schema, and satisfies all durable-state invariants. A damaged newest
head therefore falls back to the previous valid generation. Generation or
record-region exhaustion fails during planning, before any I/O.

Host tests inject a crash after zero through four completed microsteps. After
volatile writes are discarded, recovery must equal the complete state before
publication for prefixes 0–3 and the complete state after publication for
prefix 4. This is bounded enumeration of one fixed codec and block model, not
a proof for arbitrary hardware.

## QEMU storage

The kernel includes a modern virtio-mmio block driver with one polling split
virtqueue and one synchronous request. It negotiates
`VIRTIO_F_VERSION_1` and `VIRTIO_BLK_F_FLUSH`; a device missing either is
rejected. The demo deliberately starts QEMU with modern transport and reuses
the same raw image across all three processes.

The driver is intentionally narrow: one hart, one queue, one outstanding
request, fixed 512-byte sectors, and QEMU `virt`. It has no PCI transport,
interrupt-driven completion, request merging, live compaction, or physical
board claim.

## RealityBroker boundary

Two branches may independently propose the same next frontier claim from an
identical snapshot, but publication compares the complete recovered base.
After branch A publishes generation 1, branch B's proposal is stale and cannot
reuse frontier position 1.

The simulated adapter is authorized only by a recovered state that has:

- the matching claim owner;
- `DispatchStarted = true`;
- no terminal outcome.

`Succeeded`, `KnownFailure`, and `Ambiguous` are terminal outcomes. In
particular, `Ambiguous` means the system refuses to guess whether the outside
world changed. It remains visible after another reboot and does not become a
retry.

## Automated evidence

```text
npm run gate:m6:kernel
npm run determinism:m6
npm run gate:m6
```

The gate is bounded builder evidence. It is not an independent audit, global
proof, arbitrary-power-loss QEMU test, complete object store, or production
storage subsystem.
