# Milestone report: M7 demonstration release

Status: SELF-GATE PASS demonstration release.

## Identity

- Release: `0.1.0`
- Tested source commit: `a053ed01e585413111e51bfba0ad2ddf07d2ae70`
- Release tag: `v0.1.0` (annotated, points to the tested source commit)
- Date and timezone: 2026-07-28, Asia/Makassar
- Builder: primary development agent
- Independent audit: not performed
- Machine result: `gate-results/M7_DEMONSTRATION_RELEASE.json`

## Result

M7 packages the cumulative system into one versioned directory with a
freestanding RV64 kernel, blank persistent disk, browser WASM runtime,
interactive static laboratory, guided three-boot QEMU entrypoint, human
README, and exact per-file SHA-256 manifest.

The release gate builds the package twice, requires byte-identical manifests,
verifies every shipped file, runs the kernel tour from a copied package,
serves the copied browser assets over HTTP, and checks the shipped WASM for
zero imports and its declared exports.

Architecture, threat model, clean-checkout instructions, and a
claim-to-evidence table state what is real, what is simulated, and where each
visible statement is tested.

Commands:

```text
npm run release:build
npm run demo:release
npm run gate:m7:release
npm run gate:m7
```

The clean gate passed 58 Node/TypeScript semantic checks and 37 Rust workspace
checks before rerunning the milestone-specific kernel, browser, and package
checks. The 1,464-byte release manifest had SHA-256
`5379797fc13daa07713b86f31f5933c987f4a74e89937488093ce8d275784921`.
Two consecutive builds produced that manifest byte for byte.

Principal shipped binaries:

- 166,672-byte `world-kernel-riscv64.elf`, SHA-256
  `7d3a190ed77524f24f97ad71123fa6e0258debcbc0a71a9c91556fcd7aa4dd0f`;
- 1,929,403-byte `web/world_wasm.wasm`, SHA-256
  `02d33b75f0db29eb478f89ab55d60d42653aebbbdb721de457fdbb41a702f91f`;
- 1,048,576-byte blank `rwm-world-disk.img`, SHA-256
  `30e14955ebf1352266dc2ff8067e68104607e750abb9d3b36582b8af909fcb58`.

The source began clean and remained unchanged. The packaged tour completed
three QEMU processes, the packaged browser routes passed over HTTP, and the
shipped WebAssembly module had zero ambient imports.

Verdict: bounded `SELF-GATE PASS` demonstration release. It is not labeled
independently audited, hardened, production-ready, or globally proven.
