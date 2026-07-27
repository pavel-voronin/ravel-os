# x86_64 bootable platform

The x86_64 track turns the completed world-machine research release into a
flashable educational operating-system image. It is additive: it does not
replace the TypeScript specification, portable Rust runtime, browser runtime,
or RISC-V capability-kernel evidence.

## Boundary with the world semantics

Boot firmware, device discovery, interrupts, display, keyboard, disk blocks,
and network packets are platform inputs. They do not become ambient semantic
inputs to an actor turn.

The platform layer may:

- turn an explicit device event into a recorded observation;
- render already-committed world state;
- ask the durability layer to publish a logical state;
- hand an explicit external intent to the RealityBroker.

It may not:

- let host time, entropy, firmware tables, filesystem state, or packets
  silently alter a deterministic actor result;
- treat drawing pixels or updating a shell line as a durable world commit;
- claim that a FAT metadata update provides the existing publication/recovery
  contract;
- hide an uncertain external action behind an exactly-once statement.

The FAT32 volume in milestone X0 exists only to let firmware and Limine locate
the kernel. It is not the future user-visible WorldFS.

## Fixed first hardware profile

The first supported machine is intentionally narrow:

- x86_64 CPU;
- QEMU `q35`, one virtual CPU, 128 MiB RAM;
- legacy BIOS/MBR and 64-bit UEFI removable-media boot;
- Limine boot protocol base revision 6;
- 32-bit linear framebuffer;
- COM1 serial diagnostics;
- QEMU `isa-debug-exit` only as an automated-test fixture.

The initial physical profile is an x86_64 laptop that can boot unsigned
removable media through either legacy BIOS or 64-bit UEFI and expose a
framebuffer. Secure Boot must be disabled for the unsigned educational image.
No claim is made yet for Wi-Fi, touchpads, audio, suspend, multiple CPUs, every
GPU, or every USB controller.

## Image layout

`npm run x86:image` produces:

```text
dist/x86_64/
├── rwm-x86_64.img   128 MiB raw disk/USB image
├── BUILD.json       source, kernel, image, and bootloader identities
└── SHA256SUMS       image checksum
```

The image has an active MBR FAT32 partition starting at the conventional
1 MiB boundary and ending at sector 258047. It contains:

- Limine's installed BIOS stages and `limine-bios.sys`;
- `EFI/BOOT/BOOTX64.EFI` for UEFI removable-media boot;
- the same `limine.conf` for both firmware paths;
- the freestanding `world-kernel-x86` ELF.

The final 4,096 sectors are outside FAT32. X2 reserves the first 40 of those
sectors for alternating WorldFS heads and immutable payload slots. Firmware
and mtools do not treat this raw tail as part of the boot filesystem.

Limine is downloaded from a pinned release and its archive is rejected unless
its SHA-256 matches the value in the builder. This controls the bootloader
input without pretending that the generated FAT timestamps are semantic world
state.

## Milestone sequence

### X0 — Flashable graphical nucleus

Value: one raw image really boots through BIOS and UEFI, enters repository
kernel code, obtains a hardware framebuffer, draws a recognizable screen, and
emits a machine-checked serial result.

### X1 — Interrupts, input, and capability shell

Value: type commands into the kernel without granting programs ambient access.
Add an IDT, local and I/O APIC setup, PS/2 keyboard IRQ for the first physical
profile, a scrolling framebuffer console, and a shell whose handles name
explicit services.

Current result: the image boots to a graphical shell with `help`, `about`,
`ls`, `cat`, `write`, `snapshot`, `snapshots`, `revert`, `cap`, `readonly`,
`clear`, and `shutdown`. QEMU injects real PS/2 key events through IRQ1 under
both BIOS and UEFI; the gate types `cap`, checks the rights output, types
`shutdown`, and requires the controlled exit. The shell hosts the bounded
memory-resident WorldFS preview described in `docs/WORLDFS.md`.

### X2 — Durable WorldFS

Value: preserve the already interactive WorldFS across real reboots. Encode
its copy-on-write object namespace over the existing immutable records and
double-head publication model. Paths are names inside a world snapshot, not
global authority; open handles carry rights. Power-loss tests must preserve
the exact before-or-after recovery property.

Current result: `world-fs` canonically encodes a bounded logical root and
publishes it through two payload slots plus two checksummed heads. The x86
kernel drives those microsteps through a polled transitional virtio-blk PCI
queue with negotiated flush support. The interactive `sync` command publishes
the shell's current capability; a later boot recovers the highest fully valid
generation.

The gate checks all 20 modeled crash prefixes, corrupt-head fallback, blank
media, and three distinct QEMU processes sharing one copied image: BIOS
publishes generation 1, BIOS recovers it and publishes generation 2, and UEFI
recovers generation 2 exactly. Interactive BIOS and UEFI tests also type
`sync` and `status` through IRQ1.

The driver profile is QEMU legacy virtio PCI. A physical USB or SATA/NVMe
driver is not yet present, so physical-laptop WorldFS remains memory-resident
until X4 supplies the declared machine's storage path.

### X3 — Network service

Value: demonstrate explicit network authority without giving actors sockets.
Start with QEMU virtio-net and a bounded Ethernet/ARP/IPv4/ICMP/UDP profile;
TCP can be added after the authority and commitment path is demonstrated. A
broker service owns the device capability; actors can only emit typed intents
authorized by delegated endpoint capabilities.

Current result: `world-net` is a fixed-capacity `no_std` broker for Ethernet
II, ARP, unfragmented IPv4, ICMP echo, and one exact UDP service. The x86
kernel drives transitional virtio-net RX/TX queues. An accepted application
packet becomes an observation and typed intent, reserves a unique frontier,
and writes `DispatchStarted` into a flushed WorldFS generation before the
driver receives its application-dispatch token.

The gate connects the VM and host harness through an isolated QEMU datagram
backend carrying raw Ethernet frames. Port 4041 produces no response. Port
4040 accepts only `hello-rwm`, and success requires the host to validate the
exact `RWM-X3 authorized durable reply` frame. A second QEMU process uses the
same image, recovers frontier 1, and must continue with observation, intent,
frontier, and publication 2. Interactive BIOS and UEFI gates also type
`net readonly` and require SEND to remain absent.

This first bounded stack does not include TCP, DHCP, DNS, Internet access,
physical NICs, or Wi-Fi. ARP and ICMP replies are bounded protocol control
traffic; application UDP output is the path that crosses the durable broker
boundary.

### X4 — Declared physical-laptop profile

Value: boot the same image from USB on named hardware. Add only the storage,
input, display, and wired-network drivers needed by an explicitly recorded
test laptop. Broad PC compatibility and Wi-Fi remain later projects.

Each milestone requires an automated QEMU gate, a visible demonstration,
explicit negative cases, honest limitations, and a focused source commit.
