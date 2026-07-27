# v0 non-goals

- Bare metal, a bootloader, kernel capabilities, IRQs, or device drivers.
- POSIX, files, users, paths, sockets, or a shell.
- SMP or parallel actor turns.
- Shared writable memory.
- Branch merge.
- More than one effect domain per world.
- Vector commitment frontiers.
- A real external service or exactly-once claims.
- JIT compilation or arbitrary native actor code.
- Transparent persistence of stacks, registers, or in-flight handlers.
- Cryptographic proof that an external declaration is true.
- Garbage collection of unreachable immutable records.

v0 is a trusted transition model. Sandboxed actors are the next enforcement
milestone; the microkernel follows after the world semantics stabilize.
