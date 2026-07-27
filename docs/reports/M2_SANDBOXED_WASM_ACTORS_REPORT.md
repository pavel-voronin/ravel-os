# Milestone report: M2 sandboxed WebAssembly actors

Status: SELF-GATE PASS.

## Identity

- Tested source commit: `0cebdc8622c7aaacc4699ce1be269c165cba6bfb`
- Date and timezone: 2026-07-28, Asia/Makassar
- Builder: primary development agent
- Independent audit: not performed
- Machine result: `gate-results/M2_SANDBOXED_WASM_ACTORS.json`

## Human-readable result

M2 replaces the trusted built-in-only actor boundary with an interpreter that
accepts WebAssembly module bytes:

1. the sandbox serializes explicit state, input, logical time, seed,
   configuration, capability rights, code hash, envelope identity, and trusted
   fuel;
2. a normal actor computes state `7 + 35 = 42`;
3. two equivalent runs produce the same complete receipt;
4. an actor may return an effect proposal only when its context has the effect
   capability;
5. a module importing `wasi_snapshot_preview1::clock_time_get` is rejected
   before its actor turn;
6. an endless loop consumes exactly the fixed turn budget and faults without
   accepted state or effect;
7. the browser executes the interpreter nested inside the outer Rust/WASM
   artifact and accepts actual uploaded `.wasm` bytes.

## Commands

```text
npm run demo:sandbox
npm run demo:web
npm run determinism:m2
npm run gate:m2:wasm
npm run gate:m2
```

The final command began from the clean source commit above and wrote the
machine-readable result separately.

## Commands and results

| Command | Result |
| --- | --- |
| `npm ci` | PASS |
| `npm run verify` | PASS: 48 Node/TypeScript checks and 22 Rust checks |
| `npm run determinism:m2` | PASS: 3 byte-identical host transcripts |
| `npm run gate:m2:wasm` | PASS: nested samples and uploaded actor |
| `npm run demo:sandbox` | PASS: complete plain-language transcript |
| release browser artifact | PASS: 1,915,448 bytes and zero imports |

The deterministic host transcript SHA-256 was
`671a952359ad3d26bbc53f5d856c9acab0244698cd8f5d3a01e675cc0ee19f5f`.
Every Cargo invocation used the committed lock file, and the source tree
remained unchanged throughout the gate commands.

## Implemented boundary

- `world-sandbox` is `no_std`-compatible and uses deterministic B-tree-backed
  interpreter collections.
- The outer browser artifact has zero WebAssembly imports.
- Guest modules also have zero imports; any declared import is an explicit
  `ImportDenied`.
- Module size, one-page memory, proposal features, start/ABI/turn fuel, and
  result shape are bounded.
- Floating point is disabled to avoid admitting additional NaN semantics into
  this first actor ABI.
- The guest proposes a result; the sandbox independently validates both shape
  and effect capability.
- JavaScript only copies bytes, selects a visible scenario, and renders the
  numeric result. It does not decide sandbox semantics.

The exact binary layout is documented in `docs/SANDBOX_ABI.md`.

## Positive and negative evidence

- seven direct `world-sandbox` tests cover serialization, success, equivalent
  forks, capability allow/deny, forbidden import, fuel exhaustion, malformed
  bytes, and module size;
- six outer browser tests preserve the M1 story and cover the complete M2
  scenario matrix plus a real upload-buffer execution;
- the release browser artifact is below the declared 4 MiB gate bound and has
  an empty outer import list;
- three fresh host processes produce a byte-identical transcript;
- browser interaction checks exercised all five scenarios, a real uploaded
  actor, the inherited five-stage frontier demo, a clean console, and a 390 px
  responsive layout.

## Architecture impact

No normative claim, numbered invariant, logical transition, or storage
assumption changed. M2 adds an execution mechanism that enforces already
documented explicit-input, trusted-fuel, capability, and no-host-input
requirements. No ADR is required.

## Honest limitations

- The scalar M2 ABI is intentionally smaller than the eventual rich actor
  message/state ABI.
- `world-sandbox` validates a proposed actor turn but is not yet connected to
  the bootable kernel or durable publication.
- Host and browser reuse the same Rust implementation. Agreement between them
  is portability/replay evidence, not independent implementation agreement.
- The browser outer module is optimized and size-bounded, but builds are not
  yet reproducible across toolchain versions.
- No real adapter, storage implementation, QEMU kernel, user-mode task, or
  hardware memory isolation participates in this milestone.
- Builder self-gates are not independent adversarial audits and establish no
  global proof.

## Next implementation milestone

M3 is the bootable RISC-V nucleus on QEMU `virt`: deterministic UART boot,
trap handling, physical frames, page tables, user mode, two isolated tasks,
negative kernel-memory access, and controlled shutdown.

## Verdict

`SELF-GATE PASS`. The exact clean source candidate meets the declared M2 exit
contract: uploaded actor bytes run inside a bounded deterministic interpreter,
ambient imports are absent, capability and fuel denials preserve the prior
state, equivalent replay is byte-identical, and the same implementation runs
on host and nested browser WebAssembly. This is builder evidence, not an
independent audit or global proof.
