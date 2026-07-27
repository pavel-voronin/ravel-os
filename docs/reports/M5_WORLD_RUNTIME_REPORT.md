# Milestone report: M5 world runtime

Status: SELF-GATE PASS.

## Identity

- Tested source commit: `6d8b804cf8794d06daab369e01a4b93bea2a1990`
- Date and timezone: 2026-07-28, Asia/Makassar
- Builder: primary development agent
- Independent audit: not performed
- Machine result: `gate-results/M5_WORLD_RUNTIME.json`

## Result

The same fixed `no_std` Rust runtime produces a host projection and executes
inside an isolated QEMU U-mode page. Its observation arrives through
capability-authorized IPC. It demonstrates atomic state `7 -> 42`, a
state-preserving supervised fault, equivalent forks, one frontier winner, a
stale-branch denial, reversible intent 350, and causal explanation without
calling an external adapter.

Commands:

```text
npm run demo:kernel
npm run gate:m5:kernel
npm run determinism:m5
npm run gate:m5
```

No normative invariant or storage rule changed. The slice realizes existing
atomic-turn, fork, frontier, provenance, and external-boundary claims above the
M4 kernel. It remains a fixed scalar in-memory scenario; rich actors,
persistence, reboot recovery, and RealityBroker belong to later work.

The clean gate passed 54 Node/TypeScript checks and 31 Rust checks. Three fresh
QEMU boots produced normalized UART SHA-256
`d7801a2a6af1a24c42b9a162eb69f2038e403370e67ab85e5ad1c03b6bcafcdb`.
The 123,648-byte release ELF SHA-256 was
`a81df35c1878dd681fb45622edd368bc19cd5887d01dfe7c3c8256ecee7e5d1c`.
The source began clean and remained unchanged.

Verdict: `SELF-GATE PASS`. This is bounded builder evidence, not an independent
audit or global proof.
