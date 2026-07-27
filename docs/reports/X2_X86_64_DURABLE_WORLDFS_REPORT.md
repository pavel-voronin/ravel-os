# Milestone report: X2 x86_64 durable WorldFS

Status: CLEAN SELF-GATE PASS.

## Identity

- Tested source commit:
  `9767f4164b5188952362bd6a2e9f37ac1bf857aa`
- Date and timezone: 2026-07-28, Asia/Makassar
- Builder: primary development agent
- Independent audit: not performed
- Command: `npm run gate:x2:x86`

## Result

X2 makes the capability-scoped, copy-on-write WorldFS survive reboot on the
declared QEMU machine. It adds:

- a polled transitional virtio-blk PCI driver for the freestanding kernel;
- bounded PCI discovery, fixed DMA storage, capacity checks, and request
  completion timeouts;
- mandatory negotiation of the virtio block flush feature;
- a 4,096-sector raw region after the FAT32 boot partition;
- boot recovery of the highest fully valid WorldFS publication;
- interactive `sync` and `status` shell commands.

A logical `write` still creates a new immutable root without device I/O.
`sync` separately plans and executes publication: write the inactive canonical
payload, flush it, write the inactive checksummed head, then flush again.
Recovery validates each head checksum, referenced payload hash, canonical
encoding, bounds, and logical root hash before choosing a generation. The
FAT32 volume remains bootloader media and is not treated as WorldFS.

The clean gate ran these machine paths:

1. BIOS graphical self-test boot;
2. UEFI graphical self-test boot;
3. BIOS interactive boot with QEMU-injected PS/2 commands;
4. UEFI interactive boot with QEMU-injected PS/2 commands;
5. BIOS publication of generation 1 in a fresh copied image;
6. a separate BIOS process recovering generation 1 and publishing generation
   2 into that same image;
7. a separate UEFI process recovering generation 2 and its exact expected
   file bytes from that image;
8. a missing-framebuffer negative boot.

Both interactive firmware paths typed `cap`, `sync`, `status`, and `shutdown`
through the emulated keyboard and IRQ1 path. The gate required a flushed
publication generation and controlled kernel exit. The three persistence
boots did not use QEMU snapshot mode and shared one writable image, so their
recovery evidence crosses independent emulator processes and, on the final
boot, crosses firmware mode.

Clean-gate artifact identities:

- image: 134,217,728 bytes, SHA-256
  `b515fda48fb3559db8a79187fa32ee488a4cb967c916ba97accfb387889e2728`;
- kernel: 113,720 bytes, SHA-256
  `b97081c42f4af8d64fc0c0810430a185712126476a5fd3e7252825dd4f6f85f9`;
- WorldFS raw region: first sector 258,048, 4,096 sectors;
- Limine binary release: 12.3.2;
- verified Limine archive SHA-256:
  `433ac5933ef7918b6a6751db0a81e47fa122581dfb32430bc257be686f3906e5`.

Before the source commit, `npm run verify` passed 58 Node/TypeScript tests and
47 Rust workspace tests, plus the declared WebAssembly checks. The WorldFS
suite includes blank-media recovery, corrupt-newer-head fallback, canonical
round trips and rejection, and all 20 prefixes of a 19-microstep replacement
publication. Rustfmt, strict Clippy, and the complete X2 x86 gate also passed.

## Bounded claim

This is builder evidence for the QEMU `q35` profile with transitional
virtio-blk PCI, BIOS/UEFI, a framebuffer, I/O APIC, and PS/2 input. It is not
an independent audit or a general power-loss proof. The 20-prefix result is
exhaustive only for the declared fixed publication plan and in-memory sector
device model; the multi-process QEMU result is integration evidence for
successful flush and recovery paths, not physical fault injection.

The raw image can be written to a USB drive and the kernel can fall back to
memory-resident WorldFS when virtio is absent. X2 does not include USB mass
storage, AHCI, NVMe, or a physical-disk flush path, so it does not claim
reboot-durable WorldFS on arbitrary laptops. Networking is also outside X2 and
is the next milestone.
