use world_core::{Error, System, World};

fn main() {
    let mut system = System::new("demo-reality");
    let mut original = World::new("original", 0);
    original.add_pending_intent("demo-intent");
    system.insert_world(original).expect("insert original");
    system.fork_world("original", "branch-a").expect("fork A");
    system.fork_world("original", "branch-b").expect("fork B");

    println!();
    println!("Rust M1 preview — the portable core chooses one live branch");
    println!("============================================================");
    println!("1. One pending intent was copied into two isolated worlds.");

    let claim = system
        .claim_effect("branch-a", "demo-intent", 0)
        .expect("branch A must claim frontier 1");
    println!(
        "2. Branch A atomically claimed external position {}.",
        claim.position
    );

    let losing_result = system.claim_effect("branch-b", "demo-intent", 0);
    assert_eq!(losing_result, Err(Error::FrontierConflict));
    println!("3. Branch B was rejected with FrontierConflict.");
    println!(
        "4. The external frontier is {}, and exactly {} claim exists.",
        system.domain.current_frontier,
        system.claims.len()
    );
    println!();
    println!("This is the same safety rule as M0, now inside a no_std-compatible Rust crate.");
}
