# Build and run release 0.1.0

## Clean checkout requirements

- Git;
- Node.js 24 or newer with npm;
- rustup;
- QEMU with `qemu-system-riscv64`.

The repository pins Rust 1.96.0, rustfmt, clippy, and all three compilation
targets in `rust-toolchain.toml`. npm dependencies are pinned by
`package-lock.json`.

From a clean checkout of tag `v0.1.0`:

```text
npm ci
npm run release:build
```

The result is:

```text
dist/reversible-world-machine-0.1.0/
```

Run the guided kernel story:

```text
node dist/reversible-world-machine-0.1.0/demo.mjs tour
```

Run the browser laboratory:

```text
node dist/reversible-world-machine-0.1.0/demo.mjs web
```

The tour resets only the release copy of `rwm-world-disk.img` and starts three
QEMU processes. The source tree, user files, and any other disk images are not
modified.

## Reproducibility check

```text
npm run gate:m7:release
```

The gate builds the release twice and compares `ARTIFACTS.json` byte for byte.
It verifies every listed size and SHA-256, copies the package to a temporary
directory, executes its three-boot tour, serves its browser files over HTTP,
and compiles the shipped WASM to confirm zero ambient imports and the expected
exports.

This demonstrates repeatability on the pinned toolchain and current host. It
does not claim that all linkers, operating systems, QEMU versions, or CPU
architectures produce identical binaries.

## What is actually shipped

- `world-kernel-riscv64.elf`: freestanding bootable RV64 kernel;
- `rwm-world-disk.img`: blank one-megabyte demonstration disk;
- `web/world_wasm.wasm`: portable world runtime plus sandbox;
- `web/`: static Russian-language interactive explanation;
- `demo.mjs`: kernel tour and local web server;
- `ARTIFACTS.json`: exact source identity and per-file digests.

The raw disk is data for the emulated kernel, not a second operating-system
image. QEMU loads the ELF directly without firmware.
