//! A deliberately small browser ABI for the first M1 vertical slice.
//!
//! The browser is only a view and a source of explicit button presses. Every
//! snapshot is reconstructed by `world-core` from a numeric stage supplied by
//! the caller. No clock, entropy, environment value, filesystem, or network
//! result can affect the transition result.

use world_core::{Error, IntentStatus, System, World};

const DOMAIN_ID: &str = "demo-reality";
const SOURCE_WORLD_ID: &str = "original";
const BRANCH_A_ID: &str = "branch-a";
const BRANCH_B_ID: &str = "branch-b";
const INTENT_ID: &str = "demo-intent";

const STATUS_ABSENT: u32 = 0;
const STATUS_PENDING: u32 = 1;
const STATUS_RESERVED: u32 = 2;
const LOSER_NOT_ATTEMPTED: u32 = 0;
const LOSER_FRONTIER_CONFLICT: u32 = 2;
const INVALID_SNAPSHOT: u32 = 1 << 31;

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
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DemoError {
    InvalidStage,
    CoreTransitionFailed,
    UnexpectedLoserResult,
    SnapshotOutOfRange,
}

/// Reconstruct one deterministic point in the guided scenario.
///
/// Stages are cumulative:
///
/// - 0: one source world owns one pending intent;
/// - 1: two isolated child worlds contain equivalent pending intents;
/// - 2: branch A claims frontier position 1;
/// - 3: branch B attempts the stale claim and is rejected.
pub fn snapshot_for_stage(stage: u32) -> Result<DemoSnapshot, DemoError> {
    if stage > 3 {
        return Err(DemoError::InvalidStage);
    }

    let mut system = System::new(DOMAIN_ID);
    let mut source = World::new(SOURCE_WORLD_ID, 0);
    source.add_pending_intent(INTENT_ID);
    system
        .insert_world(source)
        .map_err(|_| DemoError::CoreTransitionFailed)?;

    if stage >= 1 {
        system
            .fork_world(SOURCE_WORLD_ID, BRANCH_A_ID)
            .map_err(|_| DemoError::CoreTransitionFailed)?;
        system
            .fork_world(SOURCE_WORLD_ID, BRANCH_B_ID)
            .map_err(|_| DemoError::CoreTransitionFailed)?;
    }

    if stage >= 2 {
        system
            .claim_effect(BRANCH_A_ID, INTENT_ID, 0)
            .map_err(|_| DemoError::CoreTransitionFailed)?;
    }

    let loser_result = if stage >= 3 {
        match system.claim_effect(BRANCH_B_ID, INTENT_ID, 0) {
            Err(Error::FrontierConflict) => LOSER_FRONTIER_CONFLICT,
            _ => return Err(DemoError::UnexpectedLoserResult),
        }
    } else {
        LOSER_NOT_ATTEMPTED
    };

    let snapshot = DemoSnapshot {
        stage,
        world_count: to_u32(system.worlds.len())?,
        frontier: to_u32(system.domain.current_frontier)?,
        claim_count: to_u32(system.claims.len())?,
        branch_a_status: intent_status(&system, BRANCH_A_ID),
        branch_b_status: intent_status(&system, BRANCH_B_ID),
        loser_result,
    };
    Ok(snapshot)
}

fn to_u32(value: impl TryInto<u32>) -> Result<u32, DemoError> {
    value.try_into().map_err(|_| DemoError::SnapshotOutOfRange)
}

fn intent_status(system: &System, world_id: &str) -> u32 {
    let Some(intent) = system
        .worlds
        .get(world_id)
        .and_then(|world| world.intents.get(INTENT_ID))
    else {
        return STATUS_ABSENT;
    };

    match intent.status {
        IntentStatus::Pending => STATUS_PENDING,
        IntentStatus::Reserved { .. } | IntentStatus::DispatchStarted { .. } => STATUS_RESERVED,
    }
}

fn claim_fingerprint() -> Result<u32, DemoError> {
    let mut system = System::new(DOMAIN_ID);
    let mut source = World::new(SOURCE_WORLD_ID, 0);
    source.add_pending_intent(INTENT_ID);
    system
        .insert_world(source)
        .map_err(|_| DemoError::CoreTransitionFailed)?;
    system
        .fork_world(SOURCE_WORLD_ID, BRANCH_A_ID)
        .map_err(|_| DemoError::CoreTransitionFailed)?;
    let claim = system
        .claim_effect(BRANCH_A_ID, INTENT_ID, 0)
        .map_err(|_| DemoError::CoreTransitionFailed)?;

    u32::from_str_radix(&claim.id[..8], 16).map_err(|_| DemoError::CoreTransitionFailed)
}

/// Version of the tiny numeric browser ABI.
#[unsafe(no_mangle)]
pub extern "C" fn rwm_demo_contract_version() -> u32 {
    1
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stages_expose_the_expected_monotonic_story() {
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
            })
        );
    }

    #[test]
    fn invalid_stage_is_rejected_without_a_partial_snapshot() {
        assert_eq!(snapshot_for_stage(4), Err(DemoError::InvalidStage));
        assert_eq!(rwm_demo_snapshot(4), INVALID_SNAPSHOT);
    }

    #[test]
    fn claim_fingerprint_is_stable() {
        assert_ne!(rwm_demo_claim_fingerprint(), 0);
        assert_eq!(rwm_demo_claim_fingerprint(), claim_fingerprint().unwrap());
    }
}
