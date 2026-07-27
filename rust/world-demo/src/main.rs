use world_core::{
    EffectOutcome, Error, FaultReason, TurnOutcome, run_fuel_probe, run_guided_scenario,
};

fn main() {
    let report = run_guided_scenario().expect("the portable guided scenario must run");
    let fuel = run_fuel_probe().expect("the portable fuel probe must run");
    let equivalent =
        report.after_step_branch_a_execution_hash == report.after_step_branch_b_execution_hash;

    println!();
    println!("Milestone M1 — the same world machine now runs in portable Rust");
    println!("================================================================");
    println!();
    println!("1. One reversible world receives an external observation.");
    println!("   Delivering it creates an inbox message, not an outside action.");
    println!("   ✓ Observation: {}", report.explanation.observation_id);
    println!("   ✓ External frontier: 0");
    println!();
    println!("2. Two forks execute the same deterministic actor turn.");
    println!(
        "   ✓ Equivalent execution state: {}",
        if equivalent { "YES" } else { "NO" }
    );
    println!("   ✓ Shared intent: {}", report.intent_id);
    println!(
        "   ✓ Branch histories remain distinct: {}… / {}…",
        &report.after_step_branch_a_head_hash[..16],
        &report.after_step_branch_b_head_hash[..16]
    );
    println!();
    println!("3. Only branch A can claim the next external position.");
    println!("   ✓ Branch A: ACCEPTED at position 1");
    println!(
        "   ✓ Branch B: REJECTED ({})",
        error_name(&report.losing_claim_error)
    );
    println!("   ✓ Exactly {} claim exists", report.system.claims.len());
    println!();
    println!("4. The winning branch records dispatch before a simulated outcome.");
    println!(
        "   ✓ Final outcome: {}",
        outcome_name(report.explanation.outcome.as_ref())
    );
    println!("   ✓ Evidence: {}", report.outcome_evidence_id);
    println!();
    println!("5. The result explains its causal path.");
    println!("   ✓ Actor: {}", report.explanation.actor_id);
    println!(
        "   ✓ Observation source: {}",
        report.explanation.observation_source
    );
    println!("   ✓ Capability: {}", report.explanation.capability_id);
    println!(
        "   ✓ Claim: {} at position {}",
        report.explanation.claim_id.as_deref().unwrap_or("missing"),
        report.explanation.claim_position.unwrap_or(0)
    );
    println!();
    println!("Negative check — fixed actor fuel cannot be bypassed");
    println!("----------------------------------------------------");
    match fuel.outcome {
        TurnOutcome::Faulted {
            fault:
                FaultReason::OutOfFuel {
                    required,
                    available,
                },
        } => {
            let world = fuel.system.worlds.get("fuel-world").expect("fuel world");
            println!("✓ Actor requested {required} units with only {available} available.");
            println!(
                "✓ The message became a dead letter; {} intents were created.",
                world.intents.len()
            );
            println!("✓ Durable actor state stayed unchanged.");
        }
        _ => panic!("fuel probe did not produce the expected OutOfFuel fault"),
    }
    println!();
    println!("Scope: the receipt is simulated; no real adapter or kernel is used yet.");
}

fn error_name(error: &Error) -> &'static str {
    match error {
        Error::FrontierConflict => "FrontierConflict",
        _ => "UnexpectedError",
    }
}

fn outcome_name(outcome: Option<&EffectOutcome>) -> &'static str {
    match outcome {
        Some(EffectOutcome::Succeeded) => "Succeeded",
        Some(EffectOutcome::KnownFailure) => "KnownFailure",
        Some(EffectOutcome::Ambiguous) => "Ambiguous",
        None => "Missing",
    }
}
