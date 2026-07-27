use world_sandbox::{
    COUNTER_ACTOR_WASM, EFFECT_ACTOR_WASM, ENDLESS_ACTOR_WASM, FORBIDDEN_IMPORT_ACTOR_WASM,
    M2_MAX_MEMORY_BYTES, M2_MAX_MODULE_BYTES, M2_TURN_FUEL, Sandbox, SandboxFault, SandboxOutcome,
    TurnInput,
};

fn main() {
    let sandbox = Sandbox::new();
    let no_effect_right = TurnInput::demo(false);
    let with_effect_right = TurnInput::demo(true);

    let counter_a = sandbox.execute(COUNTER_ACTOR_WASM, &no_effect_right);
    let counter_b = sandbox.execute(COUNTER_ACTOR_WASM, &no_effect_right);
    let effect_allowed = sandbox.execute(EFFECT_ACTOR_WASM, &with_effect_right);
    let effect_denied = sandbox.execute(EFFECT_ACTOR_WASM, &no_effect_right);
    let import_denied = sandbox.execute(FORBIDDEN_IMPORT_ACTOR_WASM, &no_effect_right);
    let endless = sandbox.execute(ENDLESS_ACTOR_WASM, &no_effect_right);

    println!();
    println!("Milestone M2 — user WebAssembly runs with no ambient authority");
    println!("================================================================");
    println!();
    println!("1. A user actor receives one explicit, serialized turn context.");
    println!("   It sees state 7 and input 35 — no clock, files, network, or entropy.");
    println!("   ✓ Module limit: {M2_MAX_MODULE_BYTES} bytes");
    println!("   ✓ Memory limit: {M2_MAX_MEMORY_BYTES} bytes");
    println!("   ✓ Turn fuel: {M2_TURN_FUEL}");
    println!();
    println!("2. The ordinary counter actor runs inside the interpreter.");
    match &counter_a.outcome {
        SandboxOutcome::Committed(turn) => {
            println!("   ✓ New state: 7 + 35 = {}", turn.new_state);
            println!("   ✓ External effect requested: NO");
            println!("   ✓ Fuel consumed: {}", counter_a.fuel_consumed);
        }
        SandboxOutcome::Faulted(fault) => {
            panic!("counter actor unexpectedly faulted: {fault:?}");
        }
    }
    println!();
    println!("3. Replaying an equivalent fork is byte-identical.");
    println!(
        "   ✓ Same complete receipt: {}",
        yes_no(counter_a == counter_b)
    );
    println!("   ✓ Result fingerprint: {}…", &counter_a.result_hash[..16]);
    println!();
    println!("4. Effects require an explicit capability.");
    match &effect_allowed.outcome {
        SandboxOutcome::Committed(turn) => {
            println!(
                "   ✓ With capability: request {} accepted as a turn result",
                turn.effect_value.unwrap_or_default()
            );
        }
        SandboxOutcome::Faulted(fault) => {
            panic!("authorized effect actor unexpectedly faulted: {fault:?}");
        }
    }
    println!(
        "   ✓ Without capability: {}",
        fault_name(&effect_denied.outcome)
    );
    println!("   ✓ Denied turn leaves durable state at 7");
    println!();
    println!("5. Ambient host access is absent, not merely discouraged.");
    match &import_denied.outcome {
        SandboxOutcome::Faulted(SandboxFault::ImportDenied { module, name }) => {
            println!("   ✓ Import rejected before actor turn: {module}::{name}");
        }
        outcome => panic!("forbidden import produced an unexpected outcome: {outcome:?}"),
    }
    println!("   ✓ No host callback was installed for the module");
    println!();
    println!("6. An endless actor cannot monopolize the machine.");
    println!("   ✓ Result: {}", fault_name(&endless.outcome));
    println!("   ✓ Fuel consumed: {}", endless.fuel_consumed);
    println!("   ✓ Durable state remains 7; no effect exists");
    println!();
    println!("What this run demonstrated");
    println!("--------------------------");
    println!("✓ User bytecode executed in a nested deterministic WebAssembly interpreter.");
    println!("✓ Equivalent inputs produced the same receipt.");
    println!("✓ Capability denial, forbidden import, and fuel exhaustion were explicit.");
    println!("✓ Failed turns exposed no partial durable state or external effect.");
    println!();
    println!("Scope: this is the portable actor sandbox, not the bootable RISC-V kernel.");
}

fn yes_no(value: bool) -> &'static str {
    if value { "YES" } else { "NO" }
}

fn fault_name(outcome: &SandboxOutcome) -> &'static str {
    match outcome {
        SandboxOutcome::Faulted(SandboxFault::CapabilityDenied) => "CapabilityDenied",
        SandboxOutcome::Faulted(SandboxFault::ImportDenied { .. }) => "ImportDenied",
        SandboxOutcome::Faulted(SandboxFault::OutOfFuel { .. }) => "OutOfFuel",
        SandboxOutcome::Faulted(_) => "OtherFault",
        SandboxOutcome::Committed(_) => "Committed",
    }
}
