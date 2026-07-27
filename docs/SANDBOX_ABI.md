# M2 sandbox actor ABI

Status: implemented M2 interface. This document is explanatory and does not
replace the normative transition and invariant documents.

## Purpose

The sandbox lets untrusted WebAssembly compute an actor turn without receiving
ambient host authority. Module bytes are interpreted by `world-sandbox`; they
are never linked as native code and are never given WASI or arbitrary host
callbacks.

M2 deliberately uses a small scalar actor ABI. It proves the isolation,
serialization, fuel, replay, and result-validation boundaries before the richer
world runtime is moved above the kernel. The scalar representation is not a
promise that later userland messages and state remain scalar.

## Trusted fixed policy

| Property | M2 value |
| --- | ---: |
| Actor ABI version | `1` |
| Maximum module bytes | `65,536` |
| Linear memories | exactly `1` |
| Initial and maximum memory | exactly `1` WebAssembly page (`65,536` bytes) |
| Start fuel | `10,000` |
| ABI probe fuel | `1,000` |
| Turn fuel | `50,000` |
| Floating point | disabled |
| Multi-memory, memory64, SIMD, references, tail calls | disabled |
| Host imports | none |

The public turn input does not contain a caller-selected fuel value. The
sandbox writes the trusted `50,000` value into the serialized context.

## Required module exports

```text
memory: WebAssembly memory, minimum 1 page, maximum 1 page
rwm_actor_abi_version() -> i32
rwm_actor_turn(context_ptr: i32,
               context_len: i32,
               result_ptr: i32,
               result_capacity: i32) -> i32
```

`rwm_actor_abi_version` must return `1`. `rwm_actor_turn` must return the exact
result length `64`. The sandbox supplies context at offset `0`, a zeroed result
buffer at offset `256`, and creates a fresh instance for every run.

Any declared import is rejected before instantiation. In particular, there is
no `wasi_snapshot_preview1`, clock, random source, filesystem, network,
environment, logging callback, or generic syscall import.

## Serialized `TurnContext`

All integer fields are little-endian. Reserved bytes must remain zero in the
host-produced context.

| Offset | Size | Field |
| ---: | ---: | --- |
| 0 | 4 | magic `RWC1` |
| 4 | 4 | ABI version |
| 8 | 32 | SHA-256 actor module hash |
| 40 | 8 | signed scalar durable state |
| 48 | 8 | signed scalar input value |
| 56 | 4 | rights bitset; bit 0 is effect-request authority |
| 60 | 4 | reserved |
| 64 | 8 | logical time |
| 72 | 32 | explicit deterministic PRNG seed |
| 104 | 8 | trusted turn fuel |
| 112 | 4 | deterministic configuration flags |
| 116 | 16 | semantic envelope identifier projection |
| 132 | 28 | reserved |

The module hash is computed from the exact uploaded bytes. The context hash
therefore changes if actor code changes.

## Serialized `TurnResult`

| Offset | Size | Field |
| ---: | ---: | --- |
| 0 | 4 | magic `RWR1` |
| 4 | 4 | ABI version |
| 8 | 4 | disposition; M2 accepts `0` for committed |
| 12 | 4 | flags; bit 0 requests one effect |
| 16 | 8 | proposed new scalar state |
| 24 | 8 | proposed scalar effect value |
| 32 | 4 | actor fault code; zero for committed |
| 36 | 28 | reserved, required to be zero |

The guest only proposes a result. After interpretation, the sandbox validates
the complete buffer. A requested effect is accepted only if the trusted context
rights contain bit 0. Otherwise the whole turn returns `CapabilityDenied`; the
proposed state is not accepted.

## Failure boundary

Failures are deterministic values:

- `ModuleTooLarge` or `InvalidModule`;
- `ImportDenied { module, name }`;
- instantiation, memory-limit, export, or ABI mismatch;
- `OutOfFuel`;
- `CapabilityDenied`;
- invalid serialized result;
- another deterministic WebAssembly trap.

A failed sandbox run returns no accepted new state and no effect. This M2
component validates the proposed turn but is not yet wired into durable
publication or the bootable kernel.

## Replay evidence

Every receipt records module hash, context hash, result hash, fixed fuel budget,
fuel consumed, and the complete outcome. The M2 demonstrations instantiate and
run an actor twice from identical input and require the receipts to be equal.
This is deterministic replay evidence from one implementation, not independent
oracle agreement and not a global proof.
