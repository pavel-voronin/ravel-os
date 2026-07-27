# Milestone report: M7 demonstration release

Status: implementation complete; clean self-gate pending.

## Identity

- Release: `0.1.0`
- Tested source commit: pending
- Release tag: pending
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

Final tested commit, tag, artifact digests, counts, and verdict will be
recorded after the source candidate is committed and tested cleanly.

The intended verdict is a bounded `SELF-GATE PASS` demonstration release. It
will not be labeled independently audited or hardened.
