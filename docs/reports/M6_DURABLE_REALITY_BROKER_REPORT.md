# Milestone report: M6 durable RealityBroker

Status: SELF-GATE PASS.

## Identity

- Tested source commit: `4dabed5874dbf85ab7c728027caa552387ec3f8d`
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

The clean gate passed 58 Node/TypeScript checks and 37 Rust checks. The three
normalized QEMU transcript SHA-256 values were:

- boot 1: `a8ee0473bc0df9d6688ea64c7f2648580debb54a648b276d2291e255f9b75ec5`;
- boot 2: `fd3540bc4948ed66cbd47567208426065fb58798dc06c2ffcdef720bcdce6fcf`;
- boot 3: `23bbce873d35075016ca2f56c58ef5985b3036684715efd046c722fc1814ac5c`.

The 166,672-byte release ELF SHA-256 was
`a647cff21d9e2f4d9a01a4d7111166ea8ebdebfa4572c2f8a5a4cb39075c8c7d`.
The source began clean and remained unchanged.

Verdict: `SELF-GATE PASS`. This is bounded builder evidence, not an
independent audit or global proof.
