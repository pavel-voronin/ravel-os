# Acceptance criteria

## Evidence rules

Every accepted deliverable must have:

- one documented command from a clean checkout;
- deterministic machine-readable output or transcript;
- positive and negative automated checks;
- a plain-language demonstration;
- known limitations stated beside the result;
- a focused commit whose parent is also buildable or intentionally documented.

Commands must fail with a non-zero exit status when their asserted property is
false.

## V0A-HARDENED

V0A-HARDENED is accepted only when `npm run gate:v0a`:

1. starts from dependency state reproducible with `npm ci`;
2. runs the V0A demo three times and compares its semantic projection;
3. passes ordinary TypeScript and portable Rust tests;
4. reports TS↔Rust conformance coverage without overstating it;
5. exhaustively explores the declared finite configuration and bound;
6. kills every required curated mutant with a named check;
7. checks crash-prefix refinement for `step_actor`, `fork_world`,
   `claim_effect`, and `record_effect_outcome`;
8. rejects torn heads and corrupt roots;
9. writes a machine-readable gate result;
10. supports a report whose commit and results are exact;
11. rejects post-claim child dispatch/outcome in TypeScript and independent
    Rust overlap;
12. rejects non-JSON commands and durable roots without coercion;
13. rejects per-turn caller fuel while preserving deterministic trusted
    `OutOfFuel`;
14. produces prototype-independent results for byte-identical canonical
    commands and actor inputs, using only own object fields and own dense array
    index descriptors rather than inherited iterators or methods;
15. rejects invalid publication states and ignores malformed heads plus
    schema-invalid or invariant-invalid recovery roots;
16. rejects maximum-safe-generation exhaustion before constructing storage
    steps and refuses any invalid `BufferHead`;
17. rejects Proxy-backed commands and evaluator contexts before descriptor
    traps, using one descriptor-derived snapshot for semantics;
18. rejects duplicate semantic reference sequences and self-referential state
    lineage at execution, publication, and recovery boundaries;
19. returns state-preserving `FrontierExhausted` and `LogicalTimeExhausted`
    results instead of throwing at maximum safe counters.

An independent PASS remains required before labeling a candidate
V0A-HARDENED. Project-owner direction permits M1 implementation to begin after
the concrete reported blockers pass builder verification; this does not
retroactively relabel any independent FAIL or weaken the release invariants.

## Portable runtime

- The Rust core compiles without host I/O assumptions.
- Host and WebAssembly builds execute the same transition contract.
- Shared conformance fixtures cover every overlapping TS↔Rust transition.
- Deterministic actor execution is fuel-bounded and has no ambient authority.
- The complete guided scenario runs on the Rust host and WebAssembly targets.

## Sandboxed WebAssembly actors

- User-supplied module bytes are validated and interpreted, not loaded as
  native host code.
- Actor input and output cross one documented, deterministic serialized ABI.
- Guest imports are empty; a module requesting unavailable host authority is
  rejected before its turn begins.
- Module bytes, memory, WebAssembly features, and turn execution have trusted
  fixed bounds.
- An endless actor deterministically reaches `OutOfFuel` without accepted
  state or effect.
- An effect result is accepted only when the explicit turn context contains
  the matching right.
- Equivalent runs produce byte-identical receipts.
- The browser accepts an actual `.wasm` file and runs the same Rust sandbox as
  the host.
- The M2 gate states that host/browser reuse is not independent implementation
  agreement.

## Bootable RISC-V nucleus

- A versioned RISC-V image boots on QEMU `virt` with one command.
- Kernel memory is isolated from user tasks.
- Both forbidden reads and forbidden writes reach expected page faults.
- At least two user tasks use private physical pages behind the same virtual
  layout.
- UART, traps, frame allocation, Sv39 paging, U-mode entry, and controlled
  shutdown are visible in one exact transcript.
- Three fresh virtual machines produce byte-identical normalized transcripts.
- Missing evidence, hidden fail markers, timeouts, signals, stderr, and
  non-zero exits cannot pass the host runner.

## Capability kernel

- Frames, address spaces, tasks, endpoints, IRQs, and capabilities have
  negative access tests.
- At least two user tasks communicate only when authority permits it.
- Handles are task-local and stale generations cannot regain authority.
- Attenuation and transfer reject rights amplification.
- An undersized revocation budget is state-preserving; a sufficient budget
  removes every declared descendant.
- The deterministic scheduler visibly blocks, wakes, completes, and denies
  the declared task activations.

## World runtime on the kernel

- The world runtime runs in user space above kernel IPC.
- The kernel transcript demonstrates actor turn, fork, denial, provenance,
  and controlled external intent handling.

## Persistence and replay

- Virtio-backed immutable records and double-slot `SystemHead` survive reboot.
- Crash injection exposes only exact before/after logical states.
- Replay of a fixed observation/delivery sequence produces the same semantic
  hashes.
- Competing branches cannot claim one external position.
- Ambiguous external outcomes remain explicit and cannot be silently retried
  unless adapter policy permits it.

## Demonstration release

- Clean-machine build and launch are automated.
- A browser/WebAssembly demo and a QEMU kernel demo are both available.
- Each visible claim links to an automated test and relevant invariant.
- Release artifacts are reproducible from a tag.
- An independent final adversarial audit has no unresolved release blocker.

## x86_64 educational-OS extension

### X0 flashable graphical nucleus

- One raw image contains an active MBR FAT32 partition and both BIOS and UEFI
  removable-media boot paths.
- Automated fresh QEMU boots through both firmware paths enter this
  repository's freestanding x86_64 kernel.
- The kernel obtains and writes a 32-bit linear framebuffer.
- Serial output and a test-only exit device distinguish pass from fail.
- The image records the source, kernel, bootloader, and SHA-256 identities.
- The FAT32 boot volume is explicitly not claimed as WorldFS.

### X1 interactive capability shell

- BIOS and UEFI boots initialize an IDT, local APIC, I/O APIC, and PS/2
  keyboard IRQ1 path.
- The automated gate injects real keyboard events, executes shell commands,
  and reaches controlled shutdown through both firmware paths.
- A scrolling framebuffer console shows the same shell facts as COM1.
- Shell filesystem operations require an explicit WorldFS capability.
- A write creates a new immutable root while a retained old capability reads
  the unchanged old snapshot.
- A read-only capability cannot write, and the denial is visible and tested.
- The memory-resident WorldFS preview is not described as reboot-durable.

### X2 durable WorldFS on QEMU

- One reserved raw region lies outside the FAT32 boot volume.
- Canonical snapshot decoding rejects corrupt, duplicate, oversized, trailing,
  or root-hash-inconsistent images.
- Payload and head publication remain separate storage microsteps.
- Every modeled publication crash prefix recovers exactly the old or new root.
- A corrupt newer head falls back to the previous valid generation.
- The x86 kernel negotiates a flush-capable virtio-blk PCI device and drives
  the same publication plan through actual sector requests.
- Three separate QEMU processes publish, recover/update, and recover again
  using one image, crossing BIOS to UEFI on the final boot.
- The interactive shell's `sync` and `status` commands are keyboard-driven and
  tested.
- The result is limited to the QEMU virtio profile; physical USB/SATA/NVMe
  persistence is not claimed.

### X3 capability-mediated network on QEMU

- The portable stack accepts only the declared Ethernet II, ARP, unfragmented
  IPv4, ICMP echo, and exact UDP service profile.
- Malformed checksums, lengths, destinations, ports, payloads, and protocols
  fail closed.
- Endpoint capabilities are privately created and can only lose rights.
- Packet input becomes an observation and typed output intent rather than an
  ambient actor input or socket.
- An application response can reach virtio-net TX only after endpoint SEND
  authorization, unique frontier reservation, and durable WorldFS publication
  of `DispatchStarted`.
- The automated gate sends a raw Ethernet request from a host harness through
  virtio-net RX and validates the exact Ethernet/IP/UDP reply after virtio-net
  TX.
- A second QEMU process recovers frontier 1 from the same image and uses
  observation, intent, frontier, and WorldFS publication 2 without reuse.
- A neighboring, undelegated UDP port produces no Ethernet reply.
- BIOS and UEFI keyboard gates exercise `net`, `net readonly`, and the visible
  non-amplifying SEND denial.
- The QEMU profile does not imply physical Ethernet, Wi-Fi, TCP, DNS, DHCP, or
  general Internet support.

### Extension completion

- An interrupt-driven keyboard and framebuffer console support an interactive
  capability shell.
- A copy-on-write WorldFS preserves the existing exact before-or-after
  publication/recovery property under declared crash prefixes.
- Filesystem handles and network endpoints carry explicit attenuable authority;
  path or socket names alone do not grant access.
- A virtio-net QEMU demonstration records packet input as observations and
  routes outbound effects through an explicit broker boundary.
- One named physical x86_64 laptop profile boots from USB and has documented
  display, input, storage, and wired-network results.
- Automated gates and plain-language demonstrations cover each item without
  claiming broad PC, GPU, Wi-Fi, or production compatibility.
