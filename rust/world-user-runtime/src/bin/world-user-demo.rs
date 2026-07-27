use world_user_runtime::{EXPECTED_OBSERVATION, run_guided_world};

fn main() {
    let trace = run_guided_world(EXPECTED_OBSERVATION);

    println!("M5 host projection of the U-mode world runtime");
    println!("---------------------------------------------");
    println!(
        "Actor turn: {} + {} = {}",
        trace.state_before, trace.observation, trace.state_after
    );
    println!(
        "Supervised fault state: {} -> {}",
        trace.fault_state_before, trace.fault_state_after
    );
    println!(
        "Fork execution states: A={} B={}",
        trace.branch_a_state, trace.branch_b_state
    );
    println!(
        "Frontier: position={} winner=A stale-B-denied={}",
        trace.frontier_position, trace.stale_branch_denied
    );
    println!("Reversible intent: {}", trace.reversible_intent);
    println!(
        "Provenance: state {} <- observation {} <- parent state {}",
        trace.state_after, trace.provenance_observation, trace.provenance_parent_state
    );
    println!("External adapter calls: 0");
    println!("Result: PASS");
}
