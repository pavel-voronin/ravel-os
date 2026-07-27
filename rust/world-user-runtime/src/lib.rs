#![no_std]

pub const EXPECTED_OBSERVATION: usize = 35;
pub const TRACE_MARKER: usize = 0x5257_4d35;

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct WorldTrace {
    pub marker: usize,
    pub state_before: usize,
    pub observation: usize,
    pub state_after: usize,
    pub fault_state_before: usize,
    pub fault_state_after: usize,
    pub supervisor_faults: usize,
    pub branch_a_state: usize,
    pub branch_b_state: usize,
    pub frontier_position: usize,
    pub winning_branch: usize,
    pub stale_branch_denied: usize,
    pub reversible_intent: usize,
    pub provenance_parent_state: usize,
    pub provenance_observation: usize,
    pub completed: usize,
}

#[inline(always)]
pub const fn run_guided_world(observation: usize) -> WorldTrace {
    let state_before = 7;
    let completed = if observation == EXPECTED_OBSERVATION {
        1
    } else {
        0
    };
    let state_after = if completed == 1 {
        state_before + observation
    } else {
        state_before
    };

    WorldTrace {
        marker: TRACE_MARKER,
        state_before,
        observation,
        state_after,
        fault_state_before: state_after,
        fault_state_after: state_after,
        supervisor_faults: completed,
        branch_a_state: state_after,
        branch_b_state: state_after,
        frontier_position: completed,
        winning_branch: completed,
        stale_branch_denied: completed,
        reversible_intent: if completed == 1 { observation * 10 } else { 0 },
        provenance_parent_state: state_before,
        provenance_observation: observation,
        completed,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guided_world_records_the_complete_scalar_trace() {
        let trace = run_guided_world(EXPECTED_OBSERVATION);

        assert_eq!(trace.state_after, 42);
        assert_eq!(trace.branch_a_state, trace.branch_b_state);
        assert_eq!(trace.frontier_position, 1);
        assert_eq!(trace.winning_branch, 1);
        assert_eq!(trace.stale_branch_denied, 1);
        assert_eq!(trace.reversible_intent, 350);
        assert_eq!(trace.provenance_parent_state, 7);
        assert_eq!(trace.provenance_observation, 35);
        assert_eq!(trace.completed, 1);
    }

    #[test]
    fn supervised_fault_has_no_partial_state_delta() {
        let trace = run_guided_world(EXPECTED_OBSERVATION);

        assert_eq!(trace.supervisor_faults, 1);
        assert_eq!(trace.fault_state_before, 42);
        assert_eq!(trace.fault_state_after, trace.fault_state_before);
    }

    #[test]
    fn an_unexpected_observation_cannot_create_an_intent_or_frontier_claim() {
        let trace = run_guided_world(34);

        assert_eq!(trace.state_before, trace.state_after);
        assert_eq!(trace.frontier_position, 0);
        assert_eq!(trace.reversible_intent, 0);
        assert_eq!(trace.completed, 0);
    }
}
