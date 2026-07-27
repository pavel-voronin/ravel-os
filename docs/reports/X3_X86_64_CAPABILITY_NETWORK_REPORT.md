# Milestone report: X3 x86_64 capability network

Status: CLEAN SELF-GATE PASS.

## Identity

- Tested source commit:
  `8c7f1859a896c0fa1b12afdc552b0df5e9f85dd2`
- Date and timezone: 2026-07-28, Asia/Makassar
- Builder: primary development agent
- Independent audit: not performed
- Command: `npm run gate:x3:x86`

## Result

X3 adds a bounded network service to the flashable x86 image without exposing
ambient sockets to deterministic computation. It includes:

- the fixed-capacity `no_std` `world-net` protocol and broker library;
- Ethernet II, ARP, unfragmented IPv4, ICMP echo, and one exact UDP service;
- privately created endpoint capabilities with monotonic rights attenuation;
- explicit observation, intent, frontier reservation, durable publication,
  and dispatch stages;
- a transitional virtio-net PCI driver with fixed RX/TX queues and DMA
  buffers;
- interactive `net` and `net readonly` shell commands.

An application packet can produce device output only through this sequence:

1. validate the complete declared packet profile;
2. record an observation and create a typed effect intent;
3. authorize the delegated endpoint's SEND right;
4. reserve the unique next broker frontier;
5. add `DispatchStarted` to the logical WorldFS root;
6. execute and flush the WorldFS publication;
7. construct a `DispatchStarted` token;
8. pass that token to the virtio-net application TX method.

ARP and ICMP replies use a separate, bounded protocol control path. Unknown
EtherTypes, protocols, destinations, fragments, ports, payloads, lengths, and
bad checksums fail closed.

The clean gate ran ten QEMU process paths:

1. BIOS graphical self-test;
2. UEFI graphical self-test;
3. interactive BIOS with PS/2-injected shell commands;
4. interactive UEFI with PS/2-injected shell commands;
5. BIOS WorldFS generation-1 publication;
6. BIOS generation-1 recovery and generation-2 replacement;
7. UEFI generation-2 recovery;
8. first raw-Ethernet virtio-net exchange on a fresh image;
9. second virtio-net exchange after recovering that same image;
10. missing-framebuffer negative boot.

Both interactive firmware paths typed `net`, required RECEIVE and SEND, typed
`net readonly`, and then required RECEIVE with no SEND. The capability cannot
be strengthened again during that boot.

The network harness used an isolated QEMU datagram backend carrying raw
Ethernet frames. It first sent the exact request to UDP port 4041 and required
silence. It then sent `hello-rwm` to delegated port 4040 through virtio-net RX.
Success required durable `DispatchStarted` evidence in the serial transcript
and exact validation of the returned MAC addresses, IPv4 addresses, header
checksum, UDP ports, UDP checksum, and
`RWM-X3 authorized durable reply` payload after virtio-net TX.

The harness then started a second QEMU process on the same writable image.
That boot recovered frontier 1 and WorldFS publication 1, then had to use
observation, intent, frontier, and WorldFS publication 2. Reusing position 1
or failing to recover the dispatch record would fail the gate.

Clean-gate artifact identities:

- image: 134,217,728 bytes, SHA-256
  `ecb8a4564b1a093039e1b757d3b8166c84ae2204b6f55bb93399538bce3f9d20`;
- kernel: 136,840 bytes, SHA-256
  `11321f40ebebea4db10465ce0e7807c9449ff5e3a7bdee4be010a19df7258560`;
- WorldFS raw region: first sector 258,048, 4,096 sectors;
- Limine binary release: 12.3.2;
- verified Limine archive SHA-256:
  `433ac5933ef7918b6a6751db0a81e47fa122581dfb32430bc257be686f3906e5`.

Before the source commit, `npm run verify` passed 58 Node/TypeScript tests and
56 Rust workspace tests, plus the declared WebAssembly checks. Nine
`world-net` tests cover protocol control replies, deterministic application
bytes, malformed and unauthorized input, capability attenuation, storage
failure before dispatch, competing frontiers, and recovered frontier
continuation. Rustfmt, strict Clippy, the plain-language network demo, and the
complete X3 x86 gate also passed.

## Bounded claim

This is builder evidence for QEMU `q35`, transitional virtio-net and
virtio-blk PCI, one static IPv4 address, one UDP endpoint, and two successful
process generations. It is not an independent audit, a general network stack,
or a claim of complete actor-runtime integration.

There is no TCP, DHCP, DNS, dynamic routing, general socket API, Internet
access, physical Ethernet driver, Wi-Fi, SMP, or unbounded connection state.
The polled device path handles one frame at a time. Physical USB boot may show
the shell, but absence of the QEMU virtio devices falls back to
memory-resident WorldFS and no network; physical persistence and networking
remain X4 hardware-profile work.
