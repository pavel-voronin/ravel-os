# Reversible World Machine 0.1.0

This directory is a self-contained demonstration release. It contains two
different execution surfaces:

- `world-kernel-riscv64.elf` is a freestanding kernel that boots directly on
  QEMU `virt`, enters isolated user mode, uses capability-authorized IPC, and
  persists a world through a virtio block device.
- `web/world_wasm.wasm` is the portable deterministic runtime and sandbox for
  an interactive browser laboratory. It is not the hardware kernel.

## Guided kernel tour

Requirements: Node.js 24 or newer and `qemu-system-riscv64`.

```text
node demo.mjs tour
```

The command resets only the included demonstration disk, then starts three
separate virtual machines. The visible transcript shows:

1. hardware memory isolation and capability-authorized IPC;
2. a reversible actor turn, fork, provenance, and one frontier winner;
3. a flushed immutable snapshot;
4. recovery in a new QEMU process before simulated external dispatch;
5. explicit ambiguity recovered by a third process without automatic retry.

`node demo.mjs kernel` performs one additional boot without resetting the
included disk.

## Browser laboratory

```text
node demo.mjs web
```

Open the printed local URL. The page runs the included Rust/WebAssembly
runtime, not a JavaScript reimplementation. It demonstrates fork conflict,
causal explanation, deterministic replay, fixed fuel, unavailable imports,
capability denial, and an uploaded actor module.

## Verify the files

`ARTIFACTS.json` lists the byte length and SHA-256 digest of every shipped
file. It also records the exact source commit. The release build intentionally
contains no timestamp, random identifier, or host path.

This is an educational fixed-capacity system. It is not POSIX, Linux, a
general-purpose hypervisor, a real payment adapter, a physical-hardware
portability claim, or a proof of exactly-once effects.
