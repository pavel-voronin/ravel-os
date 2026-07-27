# Milestone report: X1 x86_64 capability shell

Status: CLEAN SELF-GATE PASS.

## Identity

- Tested source commit:
  `85398273fee94d9f6dc696c345e9e6906e84af76`
- Date and timezone: 2026-07-28, Asia/Makassar
- Builder: primary development agent
- Independent audit: not performed
- Command: `npm run gate:x1:x86`

## Result

X1 turns the flashable X0 image into an interactive graphical kernel. It adds:

- a scrolling framebuffer console with an in-kernel bitmap font;
- a 512 KiB requested boot stack;
- IDT installation and a stable assembly interrupt entry;
- explicit 4 KiB cache-disabled mappings for local-APIC and I/O-APIC MMIO;
- I/O APIC IRQ1 routing and PS/2 controller initialization;
- a bounded interrupt-to-main-loop scancode queue and Set-1 decoder;
- a capability-oriented shell;
- a memory-resident immutable WorldFS instance.

The shell provides `help`, `about`, `ls`, `cat`, `write`, `snapshot`,
`snapshots`, `revert`, `cap`, `readonly`, `clear`, and `shutdown`. A shell
write adds immutable content and a new root. A retained capability continues
to read its old root. Rights attenuation cannot reintroduce write authority.

The clean gate ran six machine paths:

1. BIOS self-test boot;
2. UEFI self-test boot;
3. interactive BIOS boot with QEMU-injected PS/2 keys;
4. interactive UEFI boot with QEMU-injected PS/2 keys;
5. missing-framebuffer negative boot;
6. controlled shell shutdown in both interactive firmware paths.

The interactive tests typed `cap`, required
`root=2 read=true list=true write=true`, typed `shutdown`, and required the
kernel's controlled exit. Consequently the evidence crosses the real emulated
keyboard device, I/O APIC, assembly IRQ entry, decoder, input buffer, command
parser, and shell rather than invoking the command implementation directly.

Clean-gate artifact identities:

- image: 134,217,728 bytes, SHA-256
  `9024371d95994296a9399da1d24301b785221b1c6f6945bc758a19365f8f8794`;
- kernel: 81,072 bytes, SHA-256
  `e65a66e0b3f8c2782ef27e5da39e054ff6a51e7a4157cce4f69f2a60048e81d0`;
- Limine binary release: 12.3.2;
- verified Limine archive SHA-256:
  `433ac5933ef7918b6a6751db0a81e47fa122581dfb32430bc257be686f3906e5`.

Before the source commit, `npm run verify` passed 58 Node/TypeScript tests and
42 Rust workspace tests, plus the declared WebAssembly checks. Strict rustfmt
and Clippy passed for both `world-fs` and `x86_64-unknown-none`.

## Bounded claim

This is builder evidence for the declared QEMU `q35`, BIOS/UEFI, framebuffer,
I/O APIC, and PS/2 profile. It is not an independent audit or broad laptop
compatibility result.

WorldFS is genuinely content-addressed, copy-on-write, snapshot-preserving, and
capability-scoped, but it is still memory-resident. X1 therefore makes no
reboot-durability claim. X2 requires an x86 block driver, explicit publication
microsteps, crash-prefix evidence, and recovery of exactly the old or new root.
