# Build, boot, and flash the x86_64 image

## Build and verify

Requirements:

- Node.js 24 or newer;
- the pinned Rust toolchain from `rust-toolchain.toml`;
- `curl`, `tar`, `make`, a C compiler, and GNU mtools;
- `qemu-system-x86_64`;
- EDK2/OVMF firmware for the automated UEFI check.

From the repository root:

```text
npm ci
npm run gate:x1:x86
```

The command builds `dist/x86_64/rwm-x86_64.img`, boots through legacy BIOS and
UEFI in self-test mode, then boots both paths again in interactive mode. It
requires the executions to:

1. enter this repository's freestanding Rust `_start`;
2. receive and paint a 32-bit linear framebuffer;
3. validate the keyboard decoder, copy-on-write snapshot isolation, and
   read-only capability denial;
4. accept QEMU-injected PS/2 keys through the real I/O APIC IRQ1 handler;
5. execute `cap` and `shutdown` in the shell;
6. exit QEMU through the test-only debug device.

If EDK2 is installed somewhere unusual, set both `RWM_UEFI_CODE` and
`RWM_UEFI_VARS` to its code and variable-template files.

## See the graphical demonstration

```text
npm run demo:x86
npm run demo:x86 -- uefi
```

The first command opens the BIOS path and the second opens the UEFI path. The
colored title screen is written pixel by pixel by the kernel after firmware
and bootloader handoff. Close the QEMU window or press Ctrl-C to stop it.

The current X1 screen is an interactive text workspace rather than a desktop.
Type `help`, then try `ls`, `cat /readme`, `snapshot`,
`write /notes hello`, and `revert 0`. The current WorldFS is copy-on-write and
capability-scoped but memory-resident; durable reboot recovery and networking
remain later milestones.

## Write the image to a USB drive

Writing a raw image erases the selected device. Identify the device twice and
never substitute a system disk.

On macOS, first inspect removable disks:

```text
diskutil list
```

After replacing `N` with the exact removable disk number:

```text
diskutil unmountDisk /dev/diskN
sudo dd if=dist/x86_64/rwm-x86_64.img of=/dev/rdiskN bs=4m status=progress
diskutil eject /dev/diskN
```

On Linux, inspect block devices:

```text
lsblk -o NAME,SIZE,MODEL,TRAN,MOUNTPOINTS
```

After unmounting every mounted partition and replacing `sdX` with the exact
removable device:

```text
sudo dd if=dist/x86_64/rwm-x86_64.img of=/dev/sdX bs=4M status=progress conv=fsync
```

For the current unsigned image, disable Secure Boot. Select the USB drive in
the firmware boot menu. X1 should show the same shell as QEMU. The declared
physical input profile is a legacy PS/2-compatible keyboard path; many laptop
firmwares emulate this for built-in keyboards, but it is not yet broad
hardware evidence. A successful boot does not imply that the laptop's storage
controller, USB keyboard, or network adapter is supported.
