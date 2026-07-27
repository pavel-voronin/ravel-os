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
npm run gate:x3:x86
```

The command builds `dist/x86_64/rwm-x86_64.img`, boots through legacy BIOS and
UEFI in self-test mode, then boots both paths again in interactive mode. It
requires the executions to:

1. enter this repository's freestanding Rust `_start`;
2. receive and paint a 32-bit linear framebuffer;
3. validate the keyboard decoder, copy-on-write snapshot isolation, and
   read-only capability denial;
4. accept QEMU-injected PS/2 keys through the real I/O APIC IRQ1 handler;
5. execute `cap`, `sync`, `status`, `net`, `net readonly`, and `shutdown`;
6. use three QEMU processes to publish generation 1, recover and replace it
   with generation 2, then recover generation 2 through the other firmware;
7. reject an undelegated UDP port without an Ethernet response;
8. receive an authorized raw Ethernet/IPv4/UDP request through virtio-net,
   persist `DispatchStarted`, and return the exact expected response;
9. reboot the network image, recover frontier 1, and continue at frontier 2;
10. exit QEMU through the test-only debug device or the network harness.

If EDK2 is installed somewhere unusual, set both `RWM_UEFI_CODE` and
`RWM_UEFI_VARS` to its code and variable-template files.

## See the graphical demonstration

```text
npm run demo:x86
npm run demo:x86 -- uefi
npm run demo:x86:network
```

The first command opens the BIOS path and the second opens the UEFI path. The
colored title screen is written pixel by pixel by the kernel after firmware
and bootloader handoff. Close the QEMU window or press Ctrl-C to stop it.

The current X3 screen is an interactive text workspace rather than a desktop.
Type `help`, then try `ls`, `cat /readme`, `snapshot`,
`write /notes hello`, `sync`, `status`, and `net`. Close QEMU, launch it again,
and `cat /notes` to see the recovered durable root. `net readonly` removes the
endpoint's send authority for the current boot and cannot restore it.

The network demonstration is a plain-language, isolated host-to-kernel
exchange. It first proves that UDP port 4041 stays silent, then sends
`hello-rwm` to delegated port 4040. Success requires the kernel to persist
`DispatchStarted` before virtio-net TX and the host to validate the exact raw
Ethernet/IP/UDP response bytes. A second VM boot then repeats the exchange at
frontier and WorldFS publication 2 rather than reusing 1.

`demo:x86` reuses an existing generated image so this recovery is visible.
Running `npm run x86:image` deliberately rebuilds that generated image from
scratch and therefore resets its WorldFS region.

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
the firmware boot menu. X3 should show the same shell as QEMU. The declared
physical input profile is a legacy PS/2-compatible keyboard path; many laptop
firmwares emulate this for built-in keyboards, but it is not yet broad
hardware evidence. The X2 disk and X3 network drivers are virtio and therefore
work in the declared QEMU launch, not on the laptop's USB/SATA/NVMe or network
controllers. A physical boot does not yet imply persistent WorldFS, USB
keyboard, or network support.
