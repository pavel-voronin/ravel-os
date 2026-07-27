#![no_std]

extern crate alloc;

use alloc::{
    collections::BTreeMap,
    format,
    string::{String, ToString},
};
use serde_json::Value;
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum IntentStatus {
    Pending,
    Reserved { claim_id: String, position: u64 },
    DispatchStarted { claim_id: String, position: u64 },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EffectIntent {
    pub id: String,
    pub status: IntentStatus,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct World {
    pub id: String,
    pub external_cursor: u64,
    pub intents: BTreeMap<String, EffectIntent>,
}

impl World {
    #[must_use]
    pub fn new(id: impl Into<String>, external_cursor: u64) -> Self {
        Self {
            id: id.into(),
            external_cursor,
            intents: BTreeMap::new(),
        }
    }

    pub fn add_pending_intent(&mut self, intent_id: impl Into<String>) {
        let id = intent_id.into();
        self.intents.insert(
            id.clone(),
            EffectIntent {
                id,
                status: IntentStatus::Pending,
            },
        );
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExternalDomain {
    pub id: String,
    pub current_frontier: u64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Claim {
    pub id: String,
    pub domain_id: String,
    pub position: u64,
    pub world_id: String,
    pub intent_id: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct System {
    pub domain: ExternalDomain,
    pub worlds: BTreeMap<String, World>,
    pub claims: BTreeMap<String, Claim>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    WorldAlreadyExists,
    UnknownWorld,
    UnknownIntent,
    IntentNotPending,
    FrontierConflict,
    ClaimAlreadyExists,
    IntentNotReserved,
    ClaimOwnershipMismatch,
}

impl System {
    #[must_use]
    pub fn new(domain_id: impl Into<String>) -> Self {
        Self {
            domain: ExternalDomain {
                id: domain_id.into(),
                current_frontier: 0,
            },
            worlds: BTreeMap::new(),
            claims: BTreeMap::new(),
        }
    }

    pub fn insert_world(&mut self, world: World) -> Result<(), Error> {
        if self.worlds.contains_key(&world.id) {
            return Err(Error::WorldAlreadyExists);
        }
        self.worlds.insert(world.id.clone(), world);
        Ok(())
    }

    pub fn fork_world(&mut self, source_id: &str, child_id: &str) -> Result<(), Error> {
        if self.worlds.contains_key(child_id) {
            return Err(Error::WorldAlreadyExists);
        }
        let source = self.worlds.get(source_id).ok_or(Error::UnknownWorld)?;
        let mut child = source.clone();
        child.id = child_id.to_string();
        self.worlds.insert(child.id.clone(), child);
        Ok(())
    }

    pub fn claim_effect(
        &mut self,
        world_id: &str,
        intent_id: &str,
        expected_frontier: u64,
    ) -> Result<Claim, Error> {
        let world = self.worlds.get_mut(world_id).ok_or(Error::UnknownWorld)?;
        let intent = world
            .intents
            .get_mut(intent_id)
            .ok_or(Error::UnknownIntent)?;
        if intent.status != IntentStatus::Pending {
            return Err(Error::IntentNotPending);
        }
        if world.external_cursor != expected_frontier
            || self.domain.current_frontier != expected_frontier
        {
            return Err(Error::FrontierConflict);
        }

        let position = expected_frontier + 1;
        let claim_id = semantic_id(&[
            Value::String("claim".to_string()),
            Value::String(self.domain.id.clone()),
            Value::Number(position.into()),
        ]);
        if self.claims.contains_key(&claim_id) {
            return Err(Error::ClaimAlreadyExists);
        }

        let claim = Claim {
            id: claim_id.clone(),
            domain_id: self.domain.id.clone(),
            position,
            world_id: world_id.to_string(),
            intent_id: intent_id.to_string(),
        };
        intent.status = IntentStatus::Reserved {
            claim_id: claim_id.clone(),
            position,
        };
        world.external_cursor = position;
        self.domain.current_frontier = position;
        self.claims.insert(claim_id, claim.clone());
        Ok(claim)
    }

    pub fn mark_dispatch_started(
        &mut self,
        world_id: &str,
        intent_id: &str,
    ) -> Result<(), Error> {
        let world = self.worlds.get_mut(world_id).ok_or(Error::UnknownWorld)?;
        let intent = world
            .intents
            .get_mut(intent_id)
            .ok_or(Error::UnknownIntent)?;
        let (claim_id, position) = match &intent.status {
            IntentStatus::Reserved { claim_id, position } => (claim_id.clone(), *position),
            _ => return Err(Error::IntentNotReserved),
        };
        let claim = self
            .claims
            .get(&claim_id)
            .ok_or(Error::ClaimOwnershipMismatch)?;
        if claim.world_id != world_id
            || claim.intent_id != intent_id
            || claim.position != position
            || claim.domain_id != self.domain.id
        {
            return Err(Error::ClaimOwnershipMismatch);
        }
        intent.status = IntentStatus::DispatchStarted { claim_id, position };
        Ok(())
    }
}

#[must_use]
pub fn semantic_id(parts: &[Value]) -> String {
    let serialized = serde_json::to_string(parts).expect("ID parts are serializable JSON");
    let digest = Sha256::digest(serialized.as_bytes());
    let mut output = String::with_capacity(32);
    for byte in &digest[..16] {
        output.push_str(&format!("{byte:02x}"));
    }
    output
}

#[cfg(test)]
extern crate std;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conformance_semantic_ids_match_the_reference_fixture() {
        let fixture: Value =
            serde_json::from_str(include_str!("../../../conformance/m0-identifiers.json"))
                .expect("valid conformance fixture");
        let identifiers = fixture["identifiers"]
            .as_array()
            .expect("identifier fixture array");

        for identifier in identifiers {
            let parts = identifier["parts"].as_array().expect("parts array");
            let expected = identifier["expected"].as_str().expect("expected id");
            assert_eq!(
                semantic_id(parts),
                expected,
                "fixture {} diverged",
                identifier["name"]
            );
        }
    }

    #[test]
    fn conformance_claim_race_matches_the_shared_fixture() {
        let fixture: Value =
            serde_json::from_str(include_str!("../../../conformance/v0a-overlap.json"))
                .expect("valid overlap fixture");
        let race = &fixture["claimRace"];
        let domain_id = race["domainId"].as_str().expect("domain id");
        let original_id = race["originalWorldId"].as_str().expect("original id");
        let branch_a_id = race["branchAId"].as_str().expect("branch A id");
        let branch_b_id = race["branchBId"].as_str().expect("branch B id");
        let intent_id = race["intentId"].as_str().expect("intent id");
        let expected_frontier = race["expectedFrontier"]
            .as_u64()
            .expect("expected frontier");

        let mut system = System::new(domain_id);
        let mut original = World::new(original_id, expected_frontier);
        original.add_pending_intent(intent_id);
        system.insert_world(original).expect("insert original");
        system.fork_world(original_id, branch_a_id).expect("fork A");
        system.fork_world(original_id, branch_b_id).expect("fork B");

        let claim = system
            .claim_effect(branch_a_id, intent_id, expected_frontier)
            .expect("winner claim");
        assert_eq!(claim.id, race["claimId"].as_str().expect("claim id"));
        assert_eq!(
            claim.position,
            race["claimedPosition"].as_u64().expect("claim position")
        );
        assert_eq!(
            system.claim_effect(branch_b_id, intent_id, expected_frontier),
            Err(Error::FrontierConflict)
        );
        assert_eq!(
            system.domain.current_frontier,
            race["finalFrontier"].as_u64().expect("final frontier")
        );
        assert_eq!(
            system.claims.len() as u64,
            race["finalClaimCount"].as_u64().expect("claim count")
        );
    }

    #[test]
    fn conformance_fork_after_claim_keeps_dispatch_authority_with_owner() {
        let fixture: Value =
            serde_json::from_str(include_str!("../../../conformance/v0a-overlap.json"))
                .expect("valid overlap fixture");
        let race = &fixture["claimRace"];
        let expected = &fixture["forkAfterClaim"];
        let domain_id = race["domainId"].as_str().expect("domain id");
        let original_id = race["originalWorldId"].as_str().expect("original id");
        let source_id = expected["sourceWorldId"].as_str().expect("source id");
        let child_id = expected["childWorldId"].as_str().expect("child id");
        let intent_id = race["intentId"].as_str().expect("intent id");
        let expected_frontier = race["expectedFrontier"]
            .as_u64()
            .expect("expected frontier");

        let mut system = System::new(domain_id);
        let mut original = World::new(original_id, expected_frontier);
        original.add_pending_intent(intent_id);
        system.insert_world(original).expect("insert original");
        system.fork_world(original_id, source_id).expect("fork source");
        system
            .claim_effect(source_id, intent_id, expected_frontier)
            .expect("source claim");
        system
            .fork_world(source_id, child_id)
            .expect("fork after claim");

        assert_eq!(
            system.mark_dispatch_started(child_id, intent_id),
            Err(Error::ClaimOwnershipMismatch)
        );
        assert_eq!(
            system
                .worlds
                .get(child_id)
                .expect("child world")
                .intents
                .get(intent_id)
                .expect("child intent")
                .status,
            IntentStatus::Reserved {
                claim_id: race["claimId"].as_str().expect("claim id").to_string(),
                position: race["claimedPosition"]
                    .as_u64()
                    .expect("claim position"),
            }
        );
        system
            .mark_dispatch_started(source_id, intent_id)
            .expect("owner dispatch");
        assert!(matches!(
            system
                .worlds
                .get(source_id)
                .expect("source world")
                .intents
                .get(intent_id)
                .expect("source intent")
                .status,
            IntentStatus::DispatchStarted { .. }
        ));
        assert_eq!(
            system.claims.len() as u64,
            expected["finalClaimCount"].as_u64().expect("claim count")
        );
    }

    #[test]
    fn only_one_fork_can_claim_a_frontier_position() {
        let mut system = System::new("demo-reality");
        let mut original = World::new("original", 0);
        original.add_pending_intent("intent");
        system.insert_world(original).expect("insert original");
        system.fork_world("original", "branch-a").expect("fork A");
        system.fork_world("original", "branch-b").expect("fork B");

        let claim = system
            .claim_effect("branch-a", "intent", 0)
            .expect("branch A claim");
        assert_eq!(claim.position, 1);
        assert_eq!(
            system.claim_effect("branch-b", "intent", 0),
            Err(Error::FrontierConflict)
        );
        assert_eq!(system.domain.current_frontier, 1);
        assert_eq!(system.claims.len(), 1);
    }

    #[test]
    fn forked_mutation_does_not_change_its_sibling() {
        let mut system = System::new("demo-reality");
        let mut original = World::new("original", 0);
        original.add_pending_intent("intent");
        system.insert_world(original).expect("insert original");
        system.fork_world("original", "branch-a").expect("fork A");
        system.fork_world("original", "branch-b").expect("fork B");

        system
            .worlds
            .get_mut("branch-a")
            .expect("branch A")
            .add_pending_intent("only-in-a");

        assert!(
            !system
                .worlds
                .get("branch-b")
                .expect("branch B")
                .intents
                .contains_key("only-in-a")
        );
    }

    #[test]
    fn sha256_prefix_uses_canonical_json_bytes() {
        assert_eq!(
            semantic_id(&[Value::String("hello".to_string())]),
            "c7a0f7154e64cd96c617f251dc12c439"
        );
    }
}
