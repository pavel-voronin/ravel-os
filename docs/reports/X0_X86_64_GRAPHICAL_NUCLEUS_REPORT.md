# Milestone report: X0 x86_64 graphical nucleus

Status: CLEAN SELF-GATE PASS.

## Identity

- Tested source commit:
  `cd9da440dcb0ecbb50614d5bc327dacdf321c680`
- Date and timezone: 2026-07-28, Asia/Makassar
- Builder: primary development agent
- Independent audit: not performed
- Command: `npm run gate:x0:x86`

## Result

X0 produces one 134,217,728-byte raw image suitable for QEMU or whole-device
USB writing. The image contains an active MBR FAT32 partition, installed
Limine BIOS stages, the x86_64 UEFI removable-media executable, one
configuration, and a freestanding stable-Rust kernel.

The clean-source gate booted separate QEMU `q35` machines through:

1. legacy BIOS and the installed MBR path;
2. EDK2 UEFI and `EFI/BOOT/BOOTX64.EFI`.

Both executions entered this repository's `_start`, initialized COM1, received
a 1024×768×32 linear framebuffer, rendered the graphical title screen, printed
`RWM-X86-X0 PASS`, and deliberately ended through QEMU's test-only debug-exit
device.

A negative third boot removed the VGA device. The kernel reported
`framebuffer response missing`, printed `RWM-X86-X0 FAIL`, and returned the
declared failure status. A success marker in that transcript would have failed
the gate.

Clean-gate artifact identities:

- image SHA-256:
  `6b282954ac7fd16714b9de72865b3bd7b2426287dab14058209870a4e67cb31a`;
- kernel: 25,824 bytes, SHA-256
  `21bd06b96dcc8bfd17670f4cfbfc96eaafa6affa607903cce30d66a8688aa354`;
- Limine binary release: 12.3.2;
- verified Limine archive SHA-256:
  `433ac5933ef7918b6a6751db0a81e47fa122581dfb32430bc257be686f3906e5`.

Before the source commit, the complete existing `npm run verify` regression
passed 58 Node/TypeScript checks and 37 Rust unit tests, plus the declared
WebAssembly builds. Strict TypeScript checking, rustfmt, and Clippy for
`x86_64-unknown-none` also passed.

## Bounded claim

This is builder evidence for QEMU BIOS/UEFI handoff and linear-framebuffer
output. It is not an independent audit, a broad PC compatibility result, or a
claim that the FAT32 boot volume is WorldFS.

The kernel currently halts after its title screen. X1 adds interrupts, keyboard
input, a framebuffer console, and a capability-oriented shell. X2 adds the
first user-visible copy-on-write WorldFS.
