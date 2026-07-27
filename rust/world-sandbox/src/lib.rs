#![no_std]

extern crate alloc;

use alloc::{string::String, vec::Vec};
use sha2::{Digest, Sha256};
use wasmi::{
    Config, EnforcedLimits, Engine, Linker, Module, Store, StoreLimits, StoreLimitsBuilder,
    TrapCode,
};

pub const M2_ACTOR_ABI_VERSION: u32 = 1;
pub const M2_CONTEXT_SIZE: usize = 160;
pub const M2_RESULT_SIZE: usize = 64;
pub const M2_MAX_MODULE_BYTES: usize = 64 * 1024;
pub const M2_MAX_MEMORY_BYTES: usize = 64 * 1024;
pub const M2_START_FUEL: u64 = 10_000;
pub const M2_ABI_FUEL: u64 = 1_000;
pub const M2_TURN_FUEL: u64 = 50_000;

const CONTEXT_OFFSET: usize = 0;
const RESULT_OFFSET: usize = 256;
const CONTEXT_MAGIC: [u8; 4] = *b"RWC1";
const RESULT_MAGIC: [u8; 4] = *b"RWR1";
const EFFECT_RIGHT: u32 = 1;

pub const COUNTER_ACTOR_WASM: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/counter.wasm"));
pub const EFFECT_ACTOR_WASM: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/effect.wasm"));
pub const ENDLESS_ACTOR_WASM: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/endless.wasm"));
pub const FORBIDDEN_IMPORT_ACTOR_WASM: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/forbidden_import.wasm"));

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TurnInput {
    pub durable_state: i64,
    pub input_value: i64,
    pub logical_time: u64,
    pub prng_seed: [u8; 32],
    pub envelope_id: [u8; 16],
    pub effect_capability: bool,
    pub configuration_flags: u32,
}

impl TurnInput {
    #[must_use]
    pub const fn demo(effect_capability: bool) -> Self {
        Self {
            durable_state: 7,
            input_value: 35,
            logical_time: 1,
            prng_seed: [0x5a; 32],
            envelope_id: [0x11; 16],
            effect_capability,
            configuration_flags: 0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CommittedTurn {
    pub new_state: i64,
    pub effect_value: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SandboxFault {
    ModuleTooLarge { actual: usize, maximum: usize },
    InvalidModule,
    ImportDenied { module: String, name: String },
    InstantiationFailed,
    MissingMemory,
    InvalidMemoryLimits,
    MissingAbiExport,
    AbiMismatch { expected: u32, actual: u32 },
    MissingTurnExport,
    OutOfFuel { available: u64 },
    CapabilityDenied,
    InvalidResult,
    DeterministicTrap,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SandboxOutcome {
    Committed(CommittedTurn),
    Faulted(SandboxFault),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SandboxReceipt {
    pub module_hash: String,
    pub context_hash: String,
    pub result_hash: String,
    pub fuel_budget: u64,
    pub fuel_consumed: u64,
    pub outcome: SandboxOutcome,
}

#[derive(Clone, Debug)]
struct HostState {
    limits: StoreLimits,
}

#[derive(Clone, Debug, Default)]
pub struct Sandbox;

impl Sandbox {
    #[must_use]
    pub const fn new() -> Self {
        Self
    }

    #[must_use]
    pub fn execute(&self, wasm: &[u8], input: &TurnInput) -> SandboxReceipt {
        let module_hash = hash_bytes(wasm);
        let context = serialize_context(&module_hash, input);
        let context_hash = hash_bytes(&context);
        let outcome_and_fuel = execute_module(wasm, &context, input.effect_capability);
        let (outcome, fuel_consumed, result_bytes) = match outcome_and_fuel {
            Ok(execution) => execution,
            Err(fault) => (SandboxOutcome::Faulted(fault), 0, Vec::new()),
        };
        let result_hash = receipt_hash(&module_hash, &context_hash, &outcome, &result_bytes);
        SandboxReceipt {
            module_hash,
            context_hash,
            result_hash,
            fuel_budget: M2_TURN_FUEL,
            fuel_consumed,
            outcome,
        }
    }
}

struct Execution {
    outcome: SandboxOutcome,
    fuel_consumed: u64,
    result_bytes: Vec<u8>,
}

impl From<Execution> for (SandboxOutcome, u64, Vec<u8>) {
    fn from(value: Execution) -> Self {
        (value.outcome, value.fuel_consumed, value.result_bytes)
    }
}

fn execute_module(
    wasm: &[u8],
    context: &[u8; M2_CONTEXT_SIZE],
    effect_capability: bool,
) -> Result<(SandboxOutcome, u64, Vec<u8>), SandboxFault> {
    if wasm.len() > M2_MAX_MODULE_BYTES {
        return Err(SandboxFault::ModuleTooLarge {
            actual: wasm.len(),
            maximum: M2_MAX_MODULE_BYTES,
        });
    }

    let engine = sandbox_engine();
    let module = Module::new(&engine, wasm).map_err(|_| SandboxFault::InvalidModule)?;
    if let Some(import) = module.imports().next() {
        return Err(SandboxFault::ImportDenied {
            module: import.module().into(),
            name: import.name().into(),
        });
    }

    let limits = StoreLimitsBuilder::new()
        .memory_size(M2_MAX_MEMORY_BYTES)
        .instances(1)
        .memories(1)
        .tables(0)
        .trap_on_grow_failure(true)
        .build();
    let mut store = Store::new(&engine, HostState { limits });
    store.limiter(|state| &mut state.limits);
    store
        .set_fuel(M2_START_FUEL)
        .map_err(|_| SandboxFault::InstantiationFailed)?;
    let linker = Linker::<HostState>::new(&engine);
    let instance = linker
        .instantiate_and_start(&mut store, &module)
        .map_err(map_instantiation_error)?;

    let memory = instance
        .get_memory(&store, "memory")
        .ok_or(SandboxFault::MissingMemory)?;
    let memory_type = memory.ty(&store);
    if memory_type.minimum() != 1 || memory_type.maximum() != Some(1) {
        return Err(SandboxFault::InvalidMemoryLimits);
    }

    store
        .set_fuel(M2_ABI_FUEL)
        .map_err(|_| SandboxFault::MissingAbiExport)?;
    let abi = instance
        .get_typed_func::<(), i32>(&store, "rwm_actor_abi_version")
        .map_err(|_| SandboxFault::MissingAbiExport)?
        .call(&mut store, ())
        .map_err(map_abi_error)?;
    let actual_abi = u32::try_from(abi).unwrap_or(u32::MAX);
    if actual_abi != M2_ACTOR_ABI_VERSION {
        return Err(SandboxFault::AbiMismatch {
            expected: M2_ACTOR_ABI_VERSION,
            actual: actual_abi,
        });
    }

    let turn = instance
        .get_typed_func::<(i32, i32, i32, i32), i32>(&store, "rwm_actor_turn")
        .map_err(|_| SandboxFault::MissingTurnExport)?;
    {
        let data = memory.data_mut(&mut store);
        let required = RESULT_OFFSET + M2_RESULT_SIZE;
        if data.len() < required {
            return Err(SandboxFault::InvalidMemoryLimits);
        }
        data[CONTEXT_OFFSET..CONTEXT_OFFSET + M2_CONTEXT_SIZE].copy_from_slice(context);
        data[RESULT_OFFSET..RESULT_OFFSET + M2_RESULT_SIZE].fill(0);
    }

    store
        .set_fuel(M2_TURN_FUEL)
        .map_err(|_| SandboxFault::DeterministicTrap)?;
    let returned_len = match turn.call(
        &mut store,
        (
            CONTEXT_OFFSET as i32,
            M2_CONTEXT_SIZE as i32,
            RESULT_OFFSET as i32,
            M2_RESULT_SIZE as i32,
        ),
    ) {
        Ok(returned_len) => returned_len,
        Err(error) if error.as_trap_code() == Some(TrapCode::OutOfFuel) => {
            return Ok(Execution {
                outcome: SandboxOutcome::Faulted(SandboxFault::OutOfFuel {
                    available: M2_TURN_FUEL,
                }),
                fuel_consumed: M2_TURN_FUEL,
                result_bytes: Vec::new(),
            }
            .into());
        }
        Err(_) => {
            return Ok(Execution {
                outcome: SandboxOutcome::Faulted(SandboxFault::DeterministicTrap),
                fuel_consumed: M2_TURN_FUEL.saturating_sub(store.get_fuel().unwrap_or(0)),
                result_bytes: Vec::new(),
            }
            .into());
        }
    };
    let remaining = store
        .get_fuel()
        .map_err(|_| SandboxFault::DeterministicTrap)?;
    let fuel_consumed = M2_TURN_FUEL.saturating_sub(remaining);
    if returned_len != M2_RESULT_SIZE as i32 {
        return Ok(Execution {
            outcome: SandboxOutcome::Faulted(SandboxFault::InvalidResult),
            fuel_consumed,
            result_bytes: Vec::new(),
        }
        .into());
    }
    let result_bytes = memory.data(&store)[RESULT_OFFSET..RESULT_OFFSET + M2_RESULT_SIZE].to_vec();
    let outcome = match parse_result(&result_bytes, effect_capability) {
        Ok(outcome) => outcome,
        Err(fault) => SandboxOutcome::Faulted(fault),
    };
    Ok(Execution {
        outcome,
        fuel_consumed,
        result_bytes,
    }
    .into())
}

fn sandbox_engine() -> Engine {
    let mut config = Config::default();
    config
        .consume_fuel(true)
        .floats(false)
        .wasm_mutable_global(false)
        .wasm_sign_extension(true)
        .wasm_saturating_float_to_int(false)
        .wasm_multi_value(false)
        .wasm_multi_memory(false)
        .wasm_bulk_memory(false)
        .wasm_reference_types(false)
        .wasm_tail_call(false)
        .wasm_extended_const(false)
        .wasm_custom_page_sizes(false)
        .wasm_memory64(false)
        .wasm_wide_arithmetic(false)
        .enforced_limits(EnforcedLimits::strict());
    Engine::new(&config)
}

fn map_instantiation_error(error: wasmi::Error) -> SandboxFault {
    if error.as_trap_code() == Some(TrapCode::OutOfFuel) {
        SandboxFault::OutOfFuel {
            available: M2_START_FUEL,
        }
    } else {
        SandboxFault::InstantiationFailed
    }
}

fn map_abi_error(error: wasmi::Error) -> SandboxFault {
    if error.as_trap_code() == Some(TrapCode::OutOfFuel) {
        SandboxFault::OutOfFuel {
            available: M2_ABI_FUEL,
        }
    } else {
        SandboxFault::MissingAbiExport
    }
}

fn serialize_context(module_hash: &str, input: &TurnInput) -> [u8; M2_CONTEXT_SIZE] {
    let mut bytes = [0; M2_CONTEXT_SIZE];
    bytes[0..4].copy_from_slice(&CONTEXT_MAGIC);
    bytes[4..8].copy_from_slice(&M2_ACTOR_ABI_VERSION.to_le_bytes());
    let code_hash = decode_hash(module_hash);
    bytes[8..40].copy_from_slice(&code_hash);
    bytes[40..48].copy_from_slice(&input.durable_state.to_le_bytes());
    bytes[48..56].copy_from_slice(&input.input_value.to_le_bytes());
    let rights = if input.effect_capability {
        EFFECT_RIGHT
    } else {
        0
    };
    bytes[56..60].copy_from_slice(&rights.to_le_bytes());
    bytes[64..72].copy_from_slice(&input.logical_time.to_le_bytes());
    bytes[72..104].copy_from_slice(&input.prng_seed);
    bytes[104..112].copy_from_slice(&M2_TURN_FUEL.to_le_bytes());
    bytes[112..116].copy_from_slice(&input.configuration_flags.to_le_bytes());
    bytes[116..132].copy_from_slice(&input.envelope_id);
    bytes
}

fn parse_result(bytes: &[u8], effect_capability: bool) -> Result<SandboxOutcome, SandboxFault> {
    if bytes.len() != M2_RESULT_SIZE
        || bytes[0..4] != RESULT_MAGIC
        || read_u32(bytes, 4) != M2_ACTOR_ABI_VERSION
        || bytes[36..].iter().any(|byte| *byte != 0)
    {
        return Err(SandboxFault::InvalidResult);
    }
    let disposition = read_u32(bytes, 8);
    let flags = read_u32(bytes, 12);
    let new_state = read_i64(bytes, 16);
    let effect_value = read_i64(bytes, 24);
    let fault_code = read_u32(bytes, 32);

    match (disposition, flags, fault_code) {
        (0, 0, 0) if effect_value == 0 => Ok(SandboxOutcome::Committed(CommittedTurn {
            new_state,
            effect_value: None,
        })),
        (0, 1, 0) if effect_capability => Ok(SandboxOutcome::Committed(CommittedTurn {
            new_state,
            effect_value: Some(effect_value),
        })),
        (0, 1, 0) => Err(SandboxFault::CapabilityDenied),
        _ => Err(SandboxFault::InvalidResult),
    }
}

fn receipt_hash(
    module_hash: &str,
    context_hash: &str,
    outcome: &SandboxOutcome,
    result_bytes: &[u8],
) -> String {
    let mut projection = Vec::new();
    projection.extend_from_slice(module_hash.as_bytes());
    projection.extend_from_slice(context_hash.as_bytes());
    projection.extend_from_slice(outcome_name(outcome).as_bytes());
    projection.extend_from_slice(result_bytes);
    hash_bytes(&projection)
}

fn outcome_name(outcome: &SandboxOutcome) -> &'static str {
    match outcome {
        SandboxOutcome::Committed(_) => "Committed",
        SandboxOutcome::Faulted(SandboxFault::ModuleTooLarge { .. }) => "ModuleTooLarge",
        SandboxOutcome::Faulted(SandboxFault::InvalidModule) => "InvalidModule",
        SandboxOutcome::Faulted(SandboxFault::ImportDenied { .. }) => "ImportDenied",
        SandboxOutcome::Faulted(SandboxFault::InstantiationFailed) => "InstantiationFailed",
        SandboxOutcome::Faulted(SandboxFault::MissingMemory) => "MissingMemory",
        SandboxOutcome::Faulted(SandboxFault::InvalidMemoryLimits) => "InvalidMemoryLimits",
        SandboxOutcome::Faulted(SandboxFault::MissingAbiExport) => "MissingAbiExport",
        SandboxOutcome::Faulted(SandboxFault::AbiMismatch { .. }) => "AbiMismatch",
        SandboxOutcome::Faulted(SandboxFault::MissingTurnExport) => "MissingTurnExport",
        SandboxOutcome::Faulted(SandboxFault::OutOfFuel { .. }) => "OutOfFuel",
        SandboxOutcome::Faulted(SandboxFault::CapabilityDenied) => "CapabilityDenied",
        SandboxOutcome::Faulted(SandboxFault::InvalidResult) => "InvalidResult",
        SandboxOutcome::Faulted(SandboxFault::DeterministicTrap) => "DeterministicTrap",
    }
}

fn read_u32(bytes: &[u8], offset: usize) -> u32 {
    let mut raw = [0; 4];
    raw.copy_from_slice(&bytes[offset..offset + 4]);
    u32::from_le_bytes(raw)
}

fn read_i64(bytes: &[u8], offset: usize) -> i64 {
    let mut raw = [0; 8];
    raw.copy_from_slice(&bytes[offset..offset + 8]);
    i64::from_le_bytes(raw)
}

fn decode_hash(hash: &str) -> [u8; 32] {
    let mut decoded = [0; 32];
    for (index, target) in decoded.iter_mut().enumerate() {
        let start = index * 2;
        *target = u8::from_str_radix(&hash[start..start + 2], 16)
            .expect("hash_bytes always returns lowercase hexadecimal");
    }
    decoded
}

#[must_use]
pub fn hash_bytes(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut output = String::with_capacity(64);
    for byte in digest {
        use core::fmt::Write as _;
        write!(&mut output, "{byte:02x}").expect("writing to a String cannot fail");
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;

    #[test]
    fn counter_actor_commits_and_replays_byte_identically() {
        let sandbox = Sandbox::new();
        let input = TurnInput::demo(false);
        let first = sandbox.execute(COUNTER_ACTOR_WASM, &input);
        let second = sandbox.execute(COUNTER_ACTOR_WASM, &input);

        assert_eq!(first, second);
        assert_eq!(
            first.outcome,
            SandboxOutcome::Committed(CommittedTurn {
                new_state: 42,
                effect_value: None,
            })
        );
        assert!(first.fuel_consumed > 0);
        assert!(first.fuel_consumed < M2_TURN_FUEL);
    }

    #[test]
    fn equivalent_forks_receive_the_same_sandbox_receipt() {
        let sandbox = Sandbox::new();
        let branch_a = TurnInput::demo(false);
        let branch_b = branch_a.clone();

        assert_eq!(
            sandbox.execute(COUNTER_ACTOR_WASM, &branch_a),
            sandbox.execute(COUNTER_ACTOR_WASM, &branch_b)
        );
    }

    #[test]
    fn effect_requires_an_explicit_capability() {
        let sandbox = Sandbox::new();
        let denied = sandbox.execute(EFFECT_ACTOR_WASM, &TurnInput::demo(false));
        let allowed = sandbox.execute(EFFECT_ACTOR_WASM, &TurnInput::demo(true));

        assert_eq!(
            denied.outcome,
            SandboxOutcome::Faulted(SandboxFault::CapabilityDenied)
        );
        assert_eq!(
            allowed.outcome,
            SandboxOutcome::Committed(CommittedTurn {
                new_state: 42,
                effect_value: Some(350),
            })
        );
    }

    #[test]
    fn an_unavailable_import_is_rejected_before_execution() {
        let receipt = Sandbox::new().execute(FORBIDDEN_IMPORT_ACTOR_WASM, &TurnInput::demo(false));

        assert_eq!(
            receipt.outcome,
            SandboxOutcome::Faulted(SandboxFault::ImportDenied {
                module: "wasi_snapshot_preview1".into(),
                name: "clock_time_get".into(),
            })
        );
        assert_eq!(receipt.fuel_consumed, 0);
    }

    #[test]
    fn an_endless_actor_stops_at_the_trusted_fuel_limit() {
        let receipt = Sandbox::new().execute(ENDLESS_ACTOR_WASM, &TurnInput::demo(false));

        assert_eq!(
            receipt.outcome,
            SandboxOutcome::Faulted(SandboxFault::OutOfFuel {
                available: M2_TURN_FUEL,
            })
        );
        assert_eq!(receipt.fuel_consumed, M2_TURN_FUEL);
    }

    #[test]
    fn oversized_and_malformed_modules_never_start() {
        let sandbox = Sandbox::new();
        let oversized = vec![0; M2_MAX_MODULE_BYTES + 1];

        assert_eq!(
            sandbox.execute(&oversized, &TurnInput::demo(false)).outcome,
            SandboxOutcome::Faulted(SandboxFault::ModuleTooLarge {
                actual: M2_MAX_MODULE_BYTES + 1,
                maximum: M2_MAX_MODULE_BYTES,
            })
        );
        assert_eq!(
            sandbox
                .execute(b"not wasm", &TurnInput::demo(false))
                .outcome,
            SandboxOutcome::Faulted(SandboxFault::InvalidModule)
        );
    }

    #[test]
    fn context_serialization_includes_trusted_fuel_and_zero_reserved_bytes() {
        let module_hash = hash_bytes(COUNTER_ACTOR_WASM);
        let bytes = serialize_context(&module_hash, &TurnInput::demo(false));

        assert_eq!(&bytes[0..4], b"RWC1");
        assert_eq!(read_u32(&bytes, 4), M2_ACTOR_ABI_VERSION);
        assert_eq!(read_i64(&bytes, 40), 7);
        assert_eq!(read_i64(&bytes, 48), 35);
        let mut fuel = [0; 8];
        fuel.copy_from_slice(&bytes[104..112]);
        assert_eq!(u64::from_le_bytes(fuel), M2_TURN_FUEL);
        assert!(bytes[132..].iter().all(|byte| *byte == 0));
    }
}
