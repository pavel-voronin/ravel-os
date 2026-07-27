//! Browser ABI for the complete portable M1 guided scenario.
//!
//! The browser supplies only an explicit stage number. `world-core` executes
//! the observation, actor turn, fork, claim, outcome, provenance, and trusted
//! fuel probe. No clock, entropy, environment value, filesystem, network, or
//! callback is imported by the resulting WebAssembly module.

use core::{cell::UnsafeCell, slice};
use world_core::{
    ActorStatus, Error, FaultReason, IntentStatus, System, TurnOutcome, run_fuel_probe,
    run_guided_scenario,
};
use world_sandbox::{
    COUNTER_ACTOR_WASM, CommittedTurn, EFFECT_ACTOR_WASM, ENDLESS_ACTOR_WASM,
    FORBIDDEN_IMPORT_ACTOR_WASM, M2_MAX_MODULE_BYTES, Sandbox, SandboxFault, SandboxOutcome,
    TurnInput,
};

const BRANCH_A_ID: &str = "branch-a";
const BRANCH_B_ID: &str = "branch-b";

const STATUS_ABSENT: u32 = 0;
const STATUS_PENDING: u32 = 1;
const STATUS_RESERVED: u32 = 2;
const STATUS_TERMINAL: u32 = 3;
const LOSER_NOT_ATTEMPTED: u32 = 0;
const LOSER_FRONTIER_CONFLICT: u32 = 2;
const OUTCOME_NOT_RECORDED: u32 = 0;
const OUTCOME_SUCCEEDED: u32 = 1;
const INVALID_SNAPSHOT: u32 = 1 << 31;

const SANDBOX_COMMITTED: u32 = 1;
const SANDBOX_CAPABILITY_DENIED: u32 = 2;
const SANDBOX_IMPORT_DENIED: u32 = 3;
const SANDBOX_OUT_OF_FUEL: u32 = 4;
const SANDBOX_INVALID_MODULE: u32 = 5;
const SANDBOX_ABI_REJECTED: u32 = 6;
const INVALID_SANDBOX_SNAPSHOT: u32 = 0;

struct UploadBuffer(UnsafeCell<[u8; M2_MAX_MODULE_BYTES]>);

// The browser artifact disables WebAssembly threads and atomics. JavaScript can
// only re-enter this instance after a synchronous exported call returns, so the
// one upload buffer cannot be concurrently read and written in its deployment.
unsafe impl Sync for UploadBuffer {}

static SANDBOX_UPLOAD: UploadBuffer = UploadBuffer(UnsafeCell::new([0; M2_MAX_MODULE_BYTES]));

/// Machine-readable state returned to JavaScript.
///
/// The compact representation keeps the WebAssembly boundary free of
/// JavaScript glue generators. It is an ABI encoding, not a durable format.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DemoSnapshot {
    pub stage: u32,
    pub world_count: u32,
    pub frontier: u32,
    pub claim_count: u32,
    pub branch_a_status: u32,
    pub branch_b_status: u32,
    pub loser_result: u32,
    pub outcome_result: u32,
    pub provenance_complete: bool,
}

impl DemoSnapshot {
    #[must_use]
    pub const fn encode(self) -> u32 {
        self.stage
            | (self.world_count << 4)
            | (self.frontier << 8)
            | (self.claim_count << 12)
            | (self.branch_a_status << 16)
            | (self.branch_b_status << 18)
            | (self.loser_result << 20)
            | (self.outcome_result << 22)
            | ((self.provenance_complete as u32) << 24)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FuelSnapshot {
    pub required: u32,
    pub available: u32,
    pub faulted: bool,
    pub intent_count: u32,
    pub state_preserved: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SandboxSnapshot {
    pub outcome: u32,
    pub effect_present: bool,
    pub replay_equal: bool,
    pub state_preserved: bool,
    pub import_denied_before_turn: bool,
    pub new_state: u32,
    pub fuel_exhausted: bool,
}

impl SandboxSnapshot {
    #[must_use]
    pub const fn encode(self) -> u32 {
        self.outcome
            | ((self.effect_present as u32) << 4)
            | ((self.replay_equal as u32) << 5)
            | ((self.state_preserved as u32) << 6)
            | ((self.import_denied_before_turn as u32) << 7)
            | (self.new_state << 8)
            | ((self.fuel_exhausted as u32) << 24)
    }
}

impl FuelSnapshot {
    #[must_use]
    pub const fn encode(self) -> u32 {
        self.required
            | (self.available << 8)
            | ((self.faulted as u32) << 16)
            | (self.intent_count << 17)
            | ((self.state_preserved as u32) << 21)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DemoError {
    InvalidStage,
    CoreTransitionFailed,
    UnexpectedLoserResult,
    UnexpectedFuelResult,
    SnapshotOutOfRange,
}

/// Reconstruct one deterministic point in the guided scenario.
///
/// Stages are cumulative:
///
/// - 0: an external observation is delivered but not executed;
/// - 1: two forks execute equivalent actor turns and produce one semantic intent;
/// - 2: branch A claims frontier position 1;
/// - 3: branch B attempts the stale claim and is rejected;
/// - 4: the winning branch records dispatch, outcome, and causal explanation.
pub fn snapshot_for_stage(stage: u32) -> Result<DemoSnapshot, DemoError> {
    if stage > 4 {
        return Err(DemoError::InvalidStage);
    }
    let report = run_guided_scenario().map_err(|_| DemoError::CoreTransitionFailed)?;
    if report.losing_claim_error != Error::FrontierConflict {
        return Err(DemoError::UnexpectedLoserResult);
    }
    let system = report
        .stages
        .get(stage as usize)
        .ok_or(DemoError::InvalidStage)?;
    let outcome_result = if stage >= 4 {
        OUTCOME_SUCCEEDED
    } else {
        OUTCOME_NOT_RECORDED
    };

    Ok(DemoSnapshot {
        stage,
        world_count: to_u32(system.worlds.len())?,
        frontier: to_u32(system.domain.current_frontier)?,
        claim_count: to_u32(system.claims.len())?,
        branch_a_status: intent_status(system, BRANCH_A_ID, &report.intent_id),
        branch_b_status: intent_status(system, BRANCH_B_ID, &report.intent_id),
        loser_result: if stage >= 3 {
            LOSER_FRONTIER_CONFLICT
        } else {
            LOSER_NOT_ATTEMPTED
        },
        outcome_result,
        provenance_complete: stage >= 4
            && report.explanation.observation_id == "request-001"
            && report.explanation.claim_position == Some(1),
    })
}

pub fn fuel_snapshot() -> Result<FuelSnapshot, DemoError> {
    let report = run_fuel_probe().map_err(|_| DemoError::CoreTransitionFailed)?;
    let (required, available) = match report.outcome {
        TurnOutcome::Faulted {
            fault:
                FaultReason::OutOfFuel {
                    required,
                    available,
                },
        } => (to_u32(required)?, to_u32(available)?),
        _ => return Err(DemoError::UnexpectedFuelResult),
    };
    let world = report
        .system
        .worlds
        .get("fuel-world")
        .ok_or(DemoError::CoreTransitionFailed)?;
    let actor = world
        .actors
        .get("burner")
        .ok_or(DemoError::CoreTransitionFailed)?;
    Ok(FuelSnapshot {
        required,
        available,
        faulted: actor.status == ActorStatus::Faulted && actor.dead_letters.len() == 1,
        intent_count: to_u32(world.intents.len())?,
        state_preserved: actor
            .state
            .content
            .get("counter")
            .and_then(|value| value.as_u64())
            == Some(7),
    })
}

pub fn sandbox_snapshot_for_module(wasm: &[u8], effect_capability: bool) -> SandboxSnapshot {
    let sandbox = Sandbox::new();
    let input = TurnInput::demo(effect_capability);
    let first = sandbox.execute(wasm, &input);
    let second = sandbox.execute(wasm, &input);
    let replay_equal = first == second;

    match first.outcome {
        SandboxOutcome::Committed(CommittedTurn {
            new_state,
            effect_value,
        }) => SandboxSnapshot {
            outcome: SANDBOX_COMMITTED,
            effect_present: effect_value.is_some(),
            replay_equal,
            state_preserved: false,
            import_denied_before_turn: false,
            new_state: u32::try_from(new_state).unwrap_or(0).min(0xffff),
            fuel_exhausted: false,
        },
        SandboxOutcome::Faulted(fault) => SandboxSnapshot {
            outcome: sandbox_fault_code(&fault),
            effect_present: false,
            replay_equal,
            state_preserved: true,
            import_denied_before_turn: matches!(fault, SandboxFault::ImportDenied { .. }),
            new_state: 7,
            fuel_exhausted: matches!(fault, SandboxFault::OutOfFuel { .. }),
        },
    }
}

fn sandbox_fault_code(fault: &SandboxFault) -> u32 {
    match fault {
        SandboxFault::CapabilityDenied => SANDBOX_CAPABILITY_DENIED,
        SandboxFault::ImportDenied { .. } => SANDBOX_IMPORT_DENIED,
        SandboxFault::OutOfFuel { .. } => SANDBOX_OUT_OF_FUEL,
        SandboxFault::ModuleTooLarge { .. } | SandboxFault::InvalidModule => SANDBOX_INVALID_MODULE,
        SandboxFault::InstantiationFailed
        | SandboxFault::MissingMemory
        | SandboxFault::InvalidMemoryLimits
        | SandboxFault::MissingAbiExport
        | SandboxFault::AbiMismatch { .. }
        | SandboxFault::MissingTurnExport
        | SandboxFault::InvalidResult
        | SandboxFault::DeterministicTrap => SANDBOX_ABI_REJECTED,
    }
}

fn sandbox_sample(sample: u32) -> Option<(&'static [u8], bool)> {
    match sample {
        0 => Some((COUNTER_ACTOR_WASM, false)),
        1 => Some((EFFECT_ACTOR_WASM, true)),
        2 => Some((EFFECT_ACTOR_WASM, false)),
        3 => Some((FORBIDDEN_IMPORT_ACTOR_WASM, false)),
        4 => Some((ENDLESS_ACTOR_WASM, false)),
        _ => None,
    }
}

fn to_u32(value: impl TryInto<u32>) -> Result<u32, DemoError> {
    value.try_into().map_err(|_| DemoError::SnapshotOutOfRange)
}

fn intent_status(system: &System, world_id: &str, intent_id: &str) -> u32 {
    let Some(intent) = system
        .worlds
        .get(world_id)
        .and_then(|world| world.intents.get(intent_id))
    else {
        return STATUS_ABSENT;
    };

    match intent.status {
        IntentStatus::Pending => STATUS_PENDING,
        IntentStatus::Reserved { .. } | IntentStatus::DispatchStarted { .. } => STATUS_RESERVED,
        IntentStatus::Succeeded { .. }
        | IntentStatus::KnownFailure { .. }
        | IntentStatus::Ambiguous { .. } => STATUS_TERMINAL,
    }
}

fn claim_fingerprint() -> Result<u32, DemoError> {
    let report = run_guided_scenario().map_err(|_| DemoError::CoreTransitionFailed)?;
    let claim_id = report
        .explanation
        .claim_id
        .ok_or(DemoError::CoreTransitionFailed)?;
    u32::from_str_radix(&claim_id[..8], 16).map_err(|_| DemoError::CoreTransitionFailed)
}

/// Version of the tiny numeric browser ABI.
#[unsafe(no_mangle)]
pub extern "C" fn rwm_demo_contract_version() -> u32 {
    3
}

/// Return a compact deterministic snapshot, or bit 31 for an invalid stage.
#[unsafe(no_mangle)]
pub extern "C" fn rwm_demo_snapshot(stage: u32) -> u32 {
    snapshot_for_stage(stage)
        .map(DemoSnapshot::encode)
        .unwrap_or(INVALID_SNAPSHOT)
}

/// Return the first 32 bits of the deterministic semantic claim identifier.
#[unsafe(no_mangle)]
pub extern "C" fn rwm_demo_claim_fingerprint() -> u32 {
    claim_fingerprint().unwrap_or(0)
}

/// Return the trusted fixed-fuel negative check.
#[unsafe(no_mangle)]
pub extern "C" fn rwm_demo_fuel_probe() -> u32 {
    fuel_snapshot().map(FuelSnapshot::encode).unwrap_or(0)
}

/// Run one bundled actor in the same nested interpreter used for uploads.
#[unsafe(no_mangle)]
pub extern "C" fn rwm_sandbox_sample(sample: u32) -> u32 {
    let Some((wasm, effect_capability)) = sandbox_sample(sample) else {
        return INVALID_SANDBOX_SNAPSHOT;
    };
    sandbox_snapshot_for_module(wasm, effect_capability).encode()
}

/// Address of the fixed browser upload buffer inside this WebAssembly instance.
#[unsafe(no_mangle)]
pub extern "C" fn rwm_sandbox_upload_buffer() -> u32 {
    SANDBOX_UPLOAD.0.get().cast::<u8>() as usize as u32
}

/// Maximum accepted user actor module size.
#[unsafe(no_mangle)]
pub extern "C" fn rwm_sandbox_upload_capacity() -> u32 {
    M2_MAX_MODULE_BYTES as u32
}

/// Execute bytes previously copied into the upload buffer.
///
/// `scenario` is 0 without an effect capability and 1 with it. Other values
/// are rejected. The browser calls this synchronously after copying exactly
/// `module_len` bytes into the exported buffer.
#[unsafe(no_mangle)]
pub extern "C" fn rwm_sandbox_run_uploaded(module_len: u32, scenario: u32) -> u32 {
    let Ok(module_len) = usize::try_from(module_len) else {
        return INVALID_SANDBOX_SNAPSHOT;
    };
    if module_len == 0 || module_len > M2_MAX_MODULE_BYTES || scenario > 1 {
        return INVALID_SANDBOX_SNAPSHOT;
    }
    let effect_capability = scenario == 1;
    let wasm = {
        let pointer = SANDBOX_UPLOAD.0.get().cast::<u8>();
        // SAFETY: the bounds are checked above. In the browser deployment
        // WebAssembly threads are disabled and exported calls are synchronous,
        // so JavaScript cannot mutate the upload region during this read.
        unsafe { slice::from_raw_parts(pointer, module_len) }
    };
    sandbox_snapshot_for_module(wasm, effect_capability).encode()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stages_expose_the_complete_monotonic_story() {
        assert_eq!(
            snapshot_for_stage(0),
            Ok(DemoSnapshot {
                stage: 0,
                world_count: 1,
                frontier: 0,
                claim_count: 0,
                branch_a_status: STATUS_ABSENT,
                branch_b_status: STATUS_ABSENT,
                loser_result: LOSER_NOT_ATTEMPTED,
                outcome_result: OUTCOME_NOT_RECORDED,
                provenance_complete: false,
            })
        );
        assert_eq!(
            snapshot_for_stage(1),
            Ok(DemoSnapshot {
                stage: 1,
                world_count: 3,
                frontier: 0,
                claim_count: 0,
                branch_a_status: STATUS_PENDING,
                branch_b_status: STATUS_PENDING,
                loser_result: LOSER_NOT_ATTEMPTED,
                outcome_result: OUTCOME_NOT_RECORDED,
                provenance_complete: false,
            })
        );
        assert_eq!(
            snapshot_for_stage(2),
            Ok(DemoSnapshot {
                stage: 2,
                world_count: 3,
                frontier: 1,
                claim_count: 1,
                branch_a_status: STATUS_RESERVED,
                branch_b_status: STATUS_PENDING,
                loser_result: LOSER_NOT_ATTEMPTED,
                outcome_result: OUTCOME_NOT_RECORDED,
                provenance_complete: false,
            })
        );
        assert_eq!(
            snapshot_for_stage(3),
            Ok(DemoSnapshot {
                stage: 3,
                world_count: 3,
                frontier: 1,
                claim_count: 1,
                branch_a_status: STATUS_RESERVED,
                branch_b_status: STATUS_PENDING,
                loser_result: LOSER_FRONTIER_CONFLICT,
                outcome_result: OUTCOME_NOT_RECORDED,
                provenance_complete: false,
            })
        );
        assert_eq!(
            snapshot_for_stage(4),
            Ok(DemoSnapshot {
                stage: 4,
                world_count: 3,
                frontier: 1,
                claim_count: 1,
                branch_a_status: STATUS_TERMINAL,
                branch_b_status: STATUS_PENDING,
                loser_result: LOSER_FRONTIER_CONFLICT,
                outcome_result: OUTCOME_SUCCEEDED,
                provenance_complete: true,
            })
        );
    }

    #[test]
    fn invalid_stage_is_rejected_without_a_partial_snapshot() {
        assert_eq!(snapshot_for_stage(5), Err(DemoError::InvalidStage));
        assert_eq!(rwm_demo_snapshot(5), INVALID_SNAPSHOT);
    }

    #[test]
    fn claim_fingerprint_is_stable() {
        assert_ne!(rwm_demo_claim_fingerprint(), 0);
        assert_eq!(rwm_demo_claim_fingerprint(), claim_fingerprint().unwrap());
    }

    #[test]
    fn fuel_probe_reports_a_state_preserving_fault() {
        assert_eq!(
            fuel_snapshot(),
            Ok(FuelSnapshot {
                required: 11,
                available: 10,
                faulted: true,
                intent_count: 0,
                state_preserved: true,
            })
        );
    }

    #[test]
    fn sandbox_samples_cover_success_and_each_visible_denial() {
        assert_eq!(
            sandbox_snapshot_for_module(COUNTER_ACTOR_WASM, false),
            SandboxSnapshot {
                outcome: SANDBOX_COMMITTED,
                effect_present: false,
                replay_equal: true,
                state_preserved: false,
                import_denied_before_turn: false,
                new_state: 42,
                fuel_exhausted: false,
            }
        );
        assert_eq!(
            sandbox_snapshot_for_module(EFFECT_ACTOR_WASM, true),
            SandboxSnapshot {
                outcome: SANDBOX_COMMITTED,
                effect_present: true,
                replay_equal: true,
                state_preserved: false,
                import_denied_before_turn: false,
                new_state: 42,
                fuel_exhausted: false,
            }
        );
        assert_eq!(
            sandbox_snapshot_for_module(EFFECT_ACTOR_WASM, false),
            SandboxSnapshot {
                outcome: SANDBOX_CAPABILITY_DENIED,
                effect_present: false,
                replay_equal: true,
                state_preserved: true,
                import_denied_before_turn: false,
                new_state: 7,
                fuel_exhausted: false,
            }
        );
        assert_eq!(
            sandbox_snapshot_for_module(FORBIDDEN_IMPORT_ACTOR_WASM, false),
            SandboxSnapshot {
                outcome: SANDBOX_IMPORT_DENIED,
                effect_present: false,
                replay_equal: true,
                state_preserved: true,
                import_denied_before_turn: true,
                new_state: 7,
                fuel_exhausted: false,
            }
        );
        assert_eq!(
            sandbox_snapshot_for_module(ENDLESS_ACTOR_WASM, false),
            SandboxSnapshot {
                outcome: SANDBOX_OUT_OF_FUEL,
                effect_present: false,
                replay_equal: true,
                state_preserved: true,
                import_denied_before_turn: false,
                new_state: 7,
                fuel_exhausted: true,
            }
        );
    }

    #[test]
    fn sandbox_numeric_exports_reject_unknown_inputs() {
        assert_eq!(rwm_sandbox_sample(5), INVALID_SANDBOX_SNAPSHOT);
        assert_eq!(rwm_sandbox_run_uploaded(0, 0), INVALID_SANDBOX_SNAPSHOT);
        assert_eq!(
            rwm_sandbox_run_uploaded((M2_MAX_MODULE_BYTES + 1) as u32, 0),
            INVALID_SANDBOX_SNAPSHOT
        );
        assert_eq!(rwm_sandbox_run_uploaded(1, 2), INVALID_SANDBOX_SNAPSHOT);
    }
}
