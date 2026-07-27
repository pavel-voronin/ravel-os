# Architecture of Reversible World Machine 0.1

The project has one thesis and three execution surfaces. Deterministic,
reversible computation is allowed to branch and replay. Irreversible external
commitment crosses a separate, durable, monotonic boundary.

```text
TypeScript reference model
  transitions · invariants · bounded exploration · storage refinement
                    │ shared fixtures
                    ▼
Portable Rust runtime ───────────────► Browser WebAssembly
  world-core · world-sandbox            interactive fork/sandbox laboratory
                    │ independent kernel projection
                    ▼
RISC-V U-mode world runtime
  explicit observation over capability IPC
                    │ syscalls
                    ▼
RV64 microkernel
  traps · Sv39 · tasks · capabilities · endpoints
                    │ fixed sector API
                    ▼
world-durable ─► virtio-mmio block ─► raw QEMU disk image
  records          read/write/flush     survives process restart
  double head
```

The TypeScript model is the authoritative executable specification. Portable
Rust overlaps it through shared fixtures but is not copied from it line by
line. The browser uses the portable Rust runtime and sandbox. The browser does
not emulate or contain the RISC-V kernel.

The kernel is a separate freestanding RV64 ELF. It boots without firmware,
enters U-mode, and uses hardware page tables for isolation. The current
U-mode world runtime is a deliberately small scalar projection of the richer
portable model. Observation 35 arrives through a capability-authorized
endpoint; the runtime records state 42, a fault-preserving turn, equivalent
branches, a single frontier winner, reversible intent, and provenance.

## Kernel control path

1. QEMU loads the ELF at its linked physical address and starts one hart.
2. Machine mode installs traps, a deterministic frame allocator, and Sv39
   mappings.
3. Fixed U-mode tasks demonstrate private memory and capability-authorized
   endpoint rendezvous.
4. The world task blocks until a separate observation task sends explicit
   observation 35 through IPC.
5. The world task computes a complete `WorldTrace`; a fault has no partial
   state delta.
6. If a modern virtio block device is present, the kernel enters the durable
   M6 protocol. Otherwise it preserves the earlier diskless M5 transcript.

## Durable publication path

`world-durable` separates logical state changes from storage microsteps.
Logical methods validate actor state, frontier ownership, dispatch, and
outcome rules before an I/O plan exists. Publication then performs only:

```text
write immutable root → flush root → write inactive head → atomic head flush
```

Head slots A and B alternate by generation. Recovery validates each candidate
independently, follows its root hash, decodes the exact schema, checks logical
invariants, and chooses the valid highest generation. A newer corrupt head
does not poison the older valid state.

The RealityBroker boundary is represented by durable lifecycle state, not by
calling an adapter from actor code. Only the claim owner with a recovered
`DispatchStarted` and no terminal outcome may call the adapter. The release
adapter is simulated and returns `Ambiguous`; a later boot recovers that
uncertainty and refuses an automatic retry.

## Browser path

`world_wasm.wasm` has no ambient WebAssembly imports. JavaScript loads bytes,
calls a small exported ABI, and renders the result. Actor modules uploaded by
the user are interpreted inside the outer Rust/WASM module under fixed module,
memory, feature, ABI, and fuel bounds. JavaScript neither evaluates the actor
nor reimplements the world transitions.

## Release path

`npm run release:build` uses the pinned Rust toolchain to produce:

- a freestanding RV64 kernel ELF;
- an initially empty one-megabyte durable disk;
- the browser WASM module and static laboratory;
- one Node entrypoint for a three-boot kernel tour or local web server;
- an exact size/SHA-256 manifest with no timestamp, random identifier, or host
  path.

The release gate builds this directory twice and requires byte-identical
manifests, then runs both execution surfaces from a copied package.

## Post-0.1 x86_64 platform

The x86_64 track is a second hardware surface, not a second semantic model.
Its platform code is responsible for firmware handoff, interrupts, display,
input, storage, and network devices. The existing portable runtime and
durability contracts remain the source of world behavior.

X0 intentionally stops at this boundary:

```text
BIOS or UEFI
    │
    ▼
Pinned Limine bootloader ──► freestanding x86_64 ELF
                                  │
                                  ├── COM1 diagnostic transcript
                                  └── 32-bit framebuffer title screen
```

The FAT32 partition is boot media, not a semantic filesystem. Later WorldFS
operations will publish immutable logical roots through the durability layer;
device writes remain storage microsteps. Likewise, future packet arrival
becomes an explicit observation and outbound network activity remains brokered
rather than becoming ambient actor authority.

X1 extends that hardware path with kernel-owned 4 KiB mappings for local-APIC
and I/O-APIC MMIO, a stable assembly IRQ entry, an IDT, PS/2 controller setup,
a bounded interrupt queue, and a scrolling framebuffer console. The shell
holds an explicit WorldFS capability. Its `write` operation creates a new
immutable content-addressed root; retained capabilities continue to address old
roots. This WorldFS instance is memory-resident, so it is an interactive
copy-on-write demonstration rather than durable publication evidence.

X2 gives that logical root a separate raw storage region after the FAT32
partition:

```text
WorldFS logical write
    │ returns new immutable root; no device I/O
    ▼
sync command
    │ canonical payload + inactive head plan
    ▼
legacy virtio-blk PCI queue
    │ payload sectors → FLUSH → head sector → FLUSH
    ▼
reserved image tail
```

Recovery reads both heads independently and accepts a candidate only after its
head checksum, payload SHA-256, canonical WorldFS schema, and logical root hash
all agree. It then chooses the highest valid publication generation. FAT32 is
still only boot media and is never used as the durability mechanism.

X3 adds a separate network authority path:

```text
virtio-net RX -> validated packet observation -> UDP EffectIntent
                                               |
                         endpoint SEND capability + unique frontier
                                               |
                    WorldFS DispatchStarted publication + FLUSH
                                               |
                                      typed dispatch token
                                               |
                                          virtio-net TX
```

Only the broker can construct endpoint roots. `net readonly` intersects rights
and cannot restore SEND. The application TX entry accepts a
`DispatchStarted` token, while ARP and ICMP use a separate bounded protocol
control path. Recovered dispatch records advance the next broker frontier so a
reboot cannot silently reuse the previous position.
