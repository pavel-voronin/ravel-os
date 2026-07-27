# 0.1 release non-goals

- POSIX, files, users, paths, sockets, or a shell.
- SMP or parallel actor turns.
- Preemptive scheduling, real-time guarantees, or fairness.
- Shared writable memory.
- Branch merge.
- More than one effect domain per world.
- Vector commitment frontiers.
- A real external service or exactly-once claims.
- JIT compilation or arbitrary native actor code.
- Transparent persistence of stacks, registers, or in-flight handlers.
- Cryptographic proof that an external declaration is true.
- Garbage collection of unreachable immutable records.
- Record compaction, schema migration, or an unbounded durable log.
- PCI, networking, filesystems, USB, display, or physical-board drivers.
- A real external adapter or exactly-once guarantee.
- Secure boot, disk encryption, authentication, rollback protection, or
  remote attestation.

Release 0.1 is a fixed educational vertical slice. It demonstrates the unusual
world/fork/frontier/durability thesis; it does not attempt compatibility with a
general-purpose operating system.
