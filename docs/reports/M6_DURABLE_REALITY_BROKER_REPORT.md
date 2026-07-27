# Milestone report: M6 durable RealityBroker

Status: implementation complete; clean self-gate pending.

## Identity

- Tested source commit: pending
- Date and timezone: 2026-07-28, Asia/Makassar
- Builder: primary development agent
- Independent audit: not performed
- Machine result: `gate-results/M6_DURABLE_REALITY_BROKER.json`

## Result

The fixed scalar M5 world now has an exact 512-byte durable representation,
SHA-256 content identities, alternating checked heads, bounded publication
microsteps, and recovery that validates the complete referenced state.

The kernel drives a virtio-mmio block device directly. Three independent QEMU
processes share one raw disk: the first publishes a snapshot and frontier
winner, the second recovers before durably starting simulated external
dispatch and records ambiguity, and the third recovers that terminal
ambiguity without retrying.

Commands:

```text
npm run demo:persistence
npm run gate:m6:kernel
npm run determinism:m6
npm run gate:m6
```

No normative invariant or storage rule changed. M6 implements the existing
root-before-head, double-slot recovery, shared-frontier, durable-dispatch, and
explicit-ambiguity contracts for one fixed-capacity scalar slice.

Final clean-gate counts, transcript hashes, tested commit, and ELF digest will
be recorded after the source candidate is committed and tested cleanly.

Verdict pending. Any later `SELF-GATE PASS` remains bounded builder evidence,
not an independent audit or global proof.
