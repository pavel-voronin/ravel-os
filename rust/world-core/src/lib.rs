#![no_std]

extern crate alloc;

use alloc::{
    collections::BTreeMap,
    format,
    string::{String, ToString},
    vec,
    vec::Vec,
};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};

pub const V0_ACTOR_TURN_FUEL: u64 = 10;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum IntentStatus {
    Pending,
    Reserved {
        claim_id: String,
        position: u64,
    },
    DispatchStarted {
        claim_id: String,
        position: u64,
    },
    Succeeded {
        claim_id: String,
        position: u64,
        evidence_id: String,
    },
    KnownFailure {
        claim_id: String,
        position: u64,
        evidence_id: String,
    },
    Ambiguous {
        claim_id: String,
        position: u64,
        evidence_id: String,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EffectIntent {
    pub id: String,
    pub creator_actor_id: String,
    pub creator_history: String,
    pub observation_id: String,
    pub capability_used: String,
    pub domain_id: String,
    pub payload: Value,
    pub status: IntentStatus,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ActorDefinition {
    pub code_hash: String,
    pub runtime_abi_version: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ActorState {
    pub id: String,
    pub content: Value,
    pub previous: Option<String>,
    pub created_by: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ActorStatus {
    Runnable,
    Faulted,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FaultReason {
    OutOfFuel { required: u64, available: u64 },
    DeterministicFault { message: String },
    InvalidCapabilityOperation { message: String },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeadLetter {
    pub envelope_id: String,
    pub fault: FaultReason,
    pub fault_history: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Actor {
    pub id: String,
    pub definition: ActorDefinition,
    pub status: ActorStatus,
    pub state: ActorState,
    pub inbox: Vec<String>,
    pub dead_letters: Vec<DeadLetter>,
    pub capability_ids: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EnvelopeOrigin {
    ExternalObservation {
        observation_id: String,
        delivery_history: String,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Envelope {
    pub id: String,
    pub target_actor_id: String,
    pub payload: Value,
    pub origin: EnvelopeOrigin,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Capability {
    pub id: String,
    pub world_domain: String,
    pub holder_actor_id: String,
    pub domain_id: String,
    pub created_by: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HistoryRecord {
    pub id: String,
    pub kind: String,
    pub world_id: String,
    pub parent: Option<String>,
    pub data: Value,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct World {
    pub id: String,
    pub parent_world_id: Option<String>,
    pub forked_at: Option<String>,
    pub external_domain_id: String,
    pub external_cursor: u64,
    pub logical_time: u64,
    pub actors: BTreeMap<String, Actor>,
    pub envelopes: BTreeMap<String, Envelope>,
    pub capabilities: BTreeMap<String, Capability>,
    pub intents: BTreeMap<String, EffectIntent>,
    pub history: Vec<HistoryRecord>,
    pub history_head: String,
}

impl World {
    #[must_use]
    pub fn new(id: impl Into<String>, external_cursor: u64) -> Self {
        Self {
            id: id.into(),
            parent_world_id: None,
            forked_at: None,
            external_domain_id: String::new(),
            external_cursor,
            logical_time: 0,
            actors: BTreeMap::new(),
            envelopes: BTreeMap::new(),
            capabilities: BTreeMap::new(),
            intents: BTreeMap::new(),
            history: Vec::new(),
            history_head: String::new(),
        }
    }

    pub fn add_pending_intent(&mut self, intent_id: impl Into<String>) {
        let id = intent_id.into();
        self.intents.insert(
            id.clone(),
            EffectIntent {
                id,
                creator_actor_id: String::new(),
                creator_history: String::new(),
                observation_id: String::new(),
                capability_used: String::new(),
                domain_id: String::new(),
                payload: Value::Null,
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
    pub created_by: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Observation {
    pub id: String,
    pub source: String,
    pub payload: Value,
    pub evidence_id: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EffectOutcome {
    Succeeded,
    KnownFailure,
    Ambiguous,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OutcomeEvidence {
    pub id: String,
    pub claim_id: String,
    pub outcome: EffectOutcome,
    pub detail: Value,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IntentExplanation {
    pub actor_id: String,
    pub observation_id: String,
    pub observation_source: String,
    pub capability_id: String,
    pub turn_history_id: String,
    pub claim_id: Option<String>,
    pub claim_position: Option<u64>,
    pub outcome: Option<EffectOutcome>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TurnOutcome {
    Committed { intent_ids: Vec<String> },
    Faulted { fault: FaultReason },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct System {
    pub domain: ExternalDomain,
    pub worlds: BTreeMap<String, World>,
    pub observations: BTreeMap<String, Observation>,
    pub claims: BTreeMap<String, Claim>,
    pub outcomes: BTreeMap<String, OutcomeEvidence>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    WorldAlreadyExists,
    UnknownWorld,
    UnknownIntent,
    IntentNotPending,
    FrontierConflict,
    FrontierExhausted,
    ClaimAlreadyExists,
    IntentNotReserved,
    ClaimOwnershipMismatch,
    ActorAlreadyExists,
    EffectDomainOutsideWorld,
    ObservationAlreadyExists,
    UnknownObservation,
    UnknownActor,
    ObservationAlreadyDelivered,
    ActorNotRunnable,
    InboxEmpty,
    LogicalTimeExhausted,
    DispatchNotStarted,
    OutcomeAlreadyRecorded,
    MissingProvenance,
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
            observations: BTreeMap::new(),
            claims: BTreeMap::new(),
            outcomes: BTreeMap::new(),
        }
    }

    pub fn insert_world(&mut self, mut world: World) -> Result<(), Error> {
        if self.worlds.contains_key(&world.id) {
            return Err(Error::WorldAlreadyExists);
        }
        world.external_domain_id = self.domain.id.clone();
        if world.history.is_empty() {
            let record = first_world_history(&world.id, &self.domain.id);
            world.history_head = record.id.clone();
            world.history.push(record);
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
        child.parent_world_id = Some(source.id.clone());
        for capability in child.capabilities.values_mut() {
            capability.world_domain = child.id.clone();
        }
        let fork_record = next_history_record(
            &child,
            "ForkWorld",
            Value::String(source.id.clone()),
            json!({ "sourceWorldId": source.id }),
        );
        child.forked_at = Some(fork_record.id.clone());
        child.history_head = fork_record.id.clone();
        child.history.push(fork_record);
        self.worlds.insert(child.id.clone(), child);
        Ok(())
    }

    pub fn create_actor(
        &mut self,
        world_id: &str,
        actor_id: &str,
        code_hash: &str,
        runtime_abi_version: &str,
        initial_state: Value,
        effect_domain_id: &str,
    ) -> Result<String, Error> {
        if effect_domain_id != self.domain.id {
            return Err(Error::EffectDomainOutsideWorld);
        }
        let world = self.worlds.get_mut(world_id).ok_or(Error::UnknownWorld)?;
        if world.actors.contains_key(actor_id) {
            return Err(Error::ActorAlreadyExists);
        }
        if effect_domain_id != world.external_domain_id {
            return Err(Error::EffectDomainOutsideWorld);
        }

        let definition = ActorDefinition {
            code_hash: code_hash.to_string(),
            runtime_abi_version: runtime_abi_version.to_string(),
        };
        let actor_record = next_history_record(
            world,
            "CreateActor",
            Value::String(actor_id.to_string()),
            json!({
                "actorId": actor_id,
                "definition": {
                    "kind": "counter-v1",
                    "codeHash": code_hash,
                    "runtimeAbiVersion": runtime_abi_version,
                    "supervisorId": null
                }
            }),
        );
        let actor_history_id = actor_record.id.clone();
        install_history(world, actor_record);

        let capability_id = semantic_id(&[
            Value::String("capability".to_string()),
            Value::String(actor_id.to_string()),
            Value::String("effect".to_string()),
            Value::String(effect_domain_id.to_string()),
        ]);
        world.capabilities.insert(
            capability_id.clone(),
            Capability {
                id: capability_id.clone(),
                world_domain: world.id.clone(),
                holder_actor_id: actor_id.to_string(),
                domain_id: effect_domain_id.to_string(),
                created_by: actor_history_id.clone(),
            },
        );
        world.actors.insert(
            actor_id.to_string(),
            Actor {
                id: actor_id.to_string(),
                definition,
                status: ActorStatus::Runnable,
                state: ActorState {
                    id: semantic_id(&[
                        Value::String("actor-state".to_string()),
                        Value::String(actor_id.to_string()),
                        Value::String("bootstrap".to_string()),
                    ]),
                    content: initial_state,
                    previous: None,
                    created_by: actor_history_id,
                },
                inbox: Vec::new(),
                dead_letters: Vec::new(),
                capability_ids: vec![capability_id.clone()],
            },
        );
        Ok(capability_id)
    }

    pub fn append_observation(
        &mut self,
        observation_id: &str,
        source: &str,
        payload: Value,
    ) -> Result<String, Error> {
        if self.observations.contains_key(observation_id) {
            return Err(Error::ObservationAlreadyExists);
        }
        let evidence_id = semantic_id(&[
            Value::String("evidence".to_string()),
            Value::String("observation".to_string()),
            Value::String(observation_id.to_string()),
        ]);
        self.observations.insert(
            observation_id.to_string(),
            Observation {
                id: observation_id.to_string(),
                source: source.to_string(),
                payload,
                evidence_id: evidence_id.clone(),
            },
        );
        Ok(evidence_id)
    }

    pub fn deliver_observation(
        &mut self,
        world_id: &str,
        observation_id: &str,
        actor_id: &str,
    ) -> Result<String, Error> {
        let observation = self
            .observations
            .get(observation_id)
            .ok_or(Error::UnknownObservation)?
            .clone();
        let world = self.worlds.get_mut(world_id).ok_or(Error::UnknownWorld)?;
        if !world.actors.contains_key(actor_id) {
            return Err(Error::UnknownActor);
        }
        let message_id = semantic_id(&[
            Value::String("external-delivery".to_string()),
            Value::String(observation.id.clone()),
            Value::String(actor_id.to_string()),
        ]);
        if world.envelopes.contains_key(&message_id) {
            return Err(Error::ObservationAlreadyDelivered);
        }
        let delivery_record = next_history_record(
            world,
            "DeliverObservation",
            Value::String(message_id.clone()),
            json!({
                "observationId": observation.id,
                "actorId": actor_id,
                "messageId": message_id
            }),
        );
        let delivery_history = delivery_record.id.clone();
        install_history(world, delivery_record);
        world.envelopes.insert(
            message_id.clone(),
            Envelope {
                id: message_id.clone(),
                target_actor_id: actor_id.to_string(),
                payload: observation.payload,
                origin: EnvelopeOrigin::ExternalObservation {
                    observation_id: observation_id.to_string(),
                    delivery_history,
                },
            },
        );
        world
            .actors
            .get_mut(actor_id)
            .ok_or(Error::UnknownActor)?
            .inbox
            .push(message_id.clone());
        Ok(message_id)
    }

    pub fn step_actor(&mut self, world_id: &str, actor_id: &str) -> Result<TurnOutcome, Error> {
        let world = self.worlds.get_mut(world_id).ok_or(Error::UnknownWorld)?;
        if world.logical_time == u64::MAX {
            return Err(Error::LogicalTimeExhausted);
        }
        let actor_snapshot = world
            .actors
            .get(actor_id)
            .ok_or(Error::UnknownActor)?
            .clone();
        if actor_snapshot.status != ActorStatus::Runnable {
            return Err(Error::ActorNotRunnable);
        }
        let message_id = actor_snapshot
            .inbox
            .first()
            .ok_or(Error::InboxEmpty)?
            .clone();
        let envelope = world
            .envelopes
            .get(&message_id)
            .ok_or(Error::MissingProvenance)?
            .clone();
        let capabilities: Vec<Capability> = actor_snapshot
            .capability_ids
            .iter()
            .map(|id| {
                world
                    .capabilities
                    .get(id)
                    .cloned()
                    .ok_or(Error::MissingProvenance)
            })
            .collect::<Result<_, _>>()?;
        let evaluation = evaluate_turn(&actor_snapshot, &envelope, &capabilities);
        let turn_kind = if matches!(evaluation, TurnEvaluation::Committed { .. }) {
            "ActorTurnCommitted"
        } else {
            "ActorTurnFaulted"
        };
        let turn_history_id = history_id(
            &world.id,
            Some(&world.history_head),
            turn_kind,
            Value::String(message_id.clone()),
        );

        world
            .actors
            .get_mut(actor_id)
            .ok_or(Error::UnknownActor)?
            .inbox
            .remove(0);

        match evaluation {
            TurnEvaluation::Faulted(fault) => {
                let actor = world.actors.get_mut(actor_id).ok_or(Error::UnknownActor)?;
                actor.status = ActorStatus::Faulted;
                actor.dead_letters.push(DeadLetter {
                    envelope_id: message_id.clone(),
                    fault: fault.clone(),
                    fault_history: turn_history_id.clone(),
                });
                let record = HistoryRecord {
                    id: turn_history_id.clone(),
                    kind: "ActorTurnFaulted".to_string(),
                    world_id: world.id.clone(),
                    parent: Some(world.history_head.clone()),
                    data: json!({
                        "actorId": actor_id,
                        "envelopeId": message_id,
                        "stateBefore": actor_snapshot.state.id,
                        "fault": fault_value(&fault),
                        "supervisorMessageIds": []
                    }),
                };
                install_history(world, record);
                world.logical_time += 1;
                Ok(TurnOutcome::Faulted { fault })
            }
            TurnEvaluation::Committed {
                new_state,
                proposed_intent,
            } => {
                let previous_state = actor_snapshot.state;
                let new_state_id = semantic_id(&[
                    Value::String("actor-state".to_string()),
                    Value::String(actor_id.to_string()),
                    Value::String(message_id.clone()),
                    Value::String("result".to_string()),
                ]);
                let actor = world.actors.get_mut(actor_id).ok_or(Error::UnknownActor)?;
                actor.state = ActorState {
                    id: new_state_id.clone(),
                    content: new_state,
                    previous: Some(previous_state.id.clone()),
                    created_by: turn_history_id.clone(),
                };

                let mut intent_ids = Vec::new();
                let mut capabilities_used = Vec::new();
                if let Some(proposal) = proposed_intent {
                    let intent_id = semantic_id(&[
                        Value::String("actor-output".to_string()),
                        Value::String(actor_id.to_string()),
                        Value::String(message_id.clone()),
                        Value::String("intent".to_string()),
                        Value::Number(0_u64.into()),
                    ]);
                    let observation_id = match &envelope.origin {
                        EnvelopeOrigin::ExternalObservation { observation_id, .. } => {
                            observation_id.clone()
                        }
                    };
                    world.intents.insert(
                        intent_id.clone(),
                        EffectIntent {
                            id: intent_id.clone(),
                            creator_actor_id: actor_id.to_string(),
                            creator_history: turn_history_id.clone(),
                            observation_id,
                            capability_used: proposal.capability_id.clone(),
                            domain_id: proposal.domain_id,
                            payload: proposal.payload,
                            status: IntentStatus::Pending,
                        },
                    );
                    capabilities_used.push(proposal.capability_id);
                    intent_ids.push(intent_id);
                }
                let record = HistoryRecord {
                    id: turn_history_id.clone(),
                    kind: "ActorTurnCommitted".to_string(),
                    world_id: world.id.clone(),
                    parent: Some(world.history_head.clone()),
                    data: json!({
                        "actorId": actor_id,
                        "envelopeId": message_id,
                        "stateBefore": previous_state.id,
                        "stateAfter": new_state_id,
                        "outgoingMessageIds": [],
                        "intentIds": intent_ids,
                        "capabilitiesUsed": capabilities_used
                    }),
                };
                install_history(world, record);
                world.logical_time += 1;
                Ok(TurnOutcome::Committed { intent_ids })
            }
        }
    }

    pub fn claim_effect(
        &mut self,
        world_id: &str,
        intent_id: &str,
        expected_frontier: u64,
    ) -> Result<Claim, Error> {
        let world = self.worlds.get_mut(world_id).ok_or(Error::UnknownWorld)?;
        let intent_status = world
            .intents
            .get(intent_id)
            .ok_or(Error::UnknownIntent)?
            .status
            .clone();
        if intent_status != IntentStatus::Pending {
            return Err(Error::IntentNotPending);
        }
        if world.external_cursor != expected_frontier
            || self.domain.current_frontier != expected_frontier
        {
            return Err(Error::FrontierConflict);
        }

        let position = expected_frontier
            .checked_add(1)
            .ok_or(Error::FrontierExhausted)?;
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
            created_by: String::new(),
        };
        let claim_record = next_history_record(
            world,
            "ClaimEffect",
            Value::String(claim_id.clone()),
            json!({
                "intentId": intent_id,
                "claimId": claim_id,
                "position": position,
                "domainId": self.domain.id
            }),
        );
        let mut claim = claim;
        claim.created_by = claim_record.id.clone();
        install_history(world, claim_record);
        world
            .intents
            .get_mut(intent_id)
            .ok_or(Error::UnknownIntent)?
            .status = IntentStatus::Reserved {
            claim_id: claim_id.clone(),
            position,
        };
        world.external_cursor = position;
        self.domain.current_frontier = position;
        self.claims.insert(claim_id, claim.clone());
        Ok(claim)
    }

    pub fn mark_dispatch_started(&mut self, world_id: &str, intent_id: &str) -> Result<(), Error> {
        let world = self.worlds.get_mut(world_id).ok_or(Error::UnknownWorld)?;
        let intent_status = world
            .intents
            .get(intent_id)
            .ok_or(Error::UnknownIntent)?
            .status
            .clone();
        let (claim_id, position) = match intent_status {
            IntentStatus::Reserved { claim_id, position } => (claim_id, position),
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
        let dispatch_record = next_history_record(
            world,
            "DispatchStarted",
            Value::String(claim_id.clone()),
            json!({
                "intentId": intent_id,
                "claimId": claim_id,
                "position": position
            }),
        );
        install_history(world, dispatch_record);
        world
            .intents
            .get_mut(intent_id)
            .ok_or(Error::UnknownIntent)?
            .status = IntentStatus::DispatchStarted { claim_id, position };
        Ok(())
    }

    pub fn record_effect_outcome(
        &mut self,
        world_id: &str,
        intent_id: &str,
        outcome: EffectOutcome,
        detail: Value,
    ) -> Result<String, Error> {
        let world = self.worlds.get_mut(world_id).ok_or(Error::UnknownWorld)?;
        let intent_status = world
            .intents
            .get(intent_id)
            .ok_or(Error::UnknownIntent)?
            .status
            .clone();
        let (claim_id, position) = match intent_status {
            IntentStatus::DispatchStarted { claim_id, position } => (claim_id, position),
            _ => return Err(Error::DispatchNotStarted),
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
        if self.outcomes.contains_key(&claim_id) {
            return Err(Error::OutcomeAlreadyRecorded);
        }
        let outcome_name = outcome_name(&outcome);
        let evidence_id = semantic_id(&[
            Value::String("effect-outcome".to_string()),
            Value::String(claim_id.clone()),
            Value::String(outcome_name.to_string()),
        ]);
        let outcome_record = next_history_record(
            world,
            "EffectOutcome",
            Value::String(evidence_id.clone()),
            json!({
                "intentId": intent_id,
                "claimId": claim_id,
                "outcome": outcome_name,
                "evidenceId": evidence_id
            }),
        );
        install_history(world, outcome_record);
        world
            .intents
            .get_mut(intent_id)
            .ok_or(Error::UnknownIntent)?
            .status = match outcome {
            EffectOutcome::Succeeded => IntentStatus::Succeeded {
                claim_id: claim_id.clone(),
                position,
                evidence_id: evidence_id.clone(),
            },
            EffectOutcome::KnownFailure => IntentStatus::KnownFailure {
                claim_id: claim_id.clone(),
                position,
                evidence_id: evidence_id.clone(),
            },
            EffectOutcome::Ambiguous => IntentStatus::Ambiguous {
                claim_id: claim_id.clone(),
                position,
                evidence_id: evidence_id.clone(),
            },
        };
        self.outcomes.insert(
            claim_id.clone(),
            OutcomeEvidence {
                id: evidence_id.clone(),
                claim_id,
                outcome,
                detail,
            },
        );
        Ok(evidence_id)
    }

    pub fn explain_intent(
        &self,
        world_id: &str,
        intent_id: &str,
    ) -> Result<IntentExplanation, Error> {
        let world = self.worlds.get(world_id).ok_or(Error::UnknownWorld)?;
        let intent = world.intents.get(intent_id).ok_or(Error::UnknownIntent)?;
        let observation = self
            .observations
            .get(&intent.observation_id)
            .ok_or(Error::MissingProvenance)?;
        let claim = self
            .claims
            .values()
            .find(|claim| claim.world_id == world_id && claim.intent_id == intent_id);
        let outcome = claim.and_then(|claim| self.outcomes.get(&claim.id));
        Ok(IntentExplanation {
            actor_id: intent.creator_actor_id.clone(),
            observation_id: observation.id.clone(),
            observation_source: observation.source.clone(),
            capability_id: intent.capability_used.clone(),
            turn_history_id: intent.creator_history.clone(),
            claim_id: claim.map(|claim| claim.id.clone()),
            claim_position: claim.map(|claim| claim.position),
            outcome: outcome.map(|evidence| evidence.outcome.clone()),
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct ProposedIntent {
    domain_id: String,
    payload: Value,
    capability_id: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum TurnEvaluation {
    Committed {
        new_state: Value,
        proposed_intent: Option<ProposedIntent>,
    },
    Faulted(FaultReason),
}

fn evaluate_turn(
    actor: &Actor,
    envelope: &Envelope,
    capabilities: &[Capability],
) -> TurnEvaluation {
    let Some(kind) = envelope.payload.get("kind").and_then(Value::as_str) else {
        return TurnEvaluation::Faulted(FaultReason::DeterministicFault {
            message: "Invalid counter-v1 message".to_string(),
        });
    };
    if kind == "fault" {
        return TurnEvaluation::Faulted(FaultReason::DeterministicFault {
            message: envelope
                .payload
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("explicit deterministic fault")
                .to_string(),
        });
    }
    let required_fuel = match kind {
        "burn" => envelope
            .payload
            .get("cost")
            .and_then(Value::as_u64)
            .unwrap_or(u64::MAX),
        "increment" => 1,
        "emit" => 2,
        _ => {
            return TurnEvaluation::Faulted(FaultReason::DeterministicFault {
                message: "Invalid counter-v1 message".to_string(),
            });
        }
    };
    if required_fuel > V0_ACTOR_TURN_FUEL {
        return TurnEvaluation::Faulted(FaultReason::OutOfFuel {
            required: required_fuel,
            available: V0_ACTOR_TURN_FUEL,
        });
    }

    if kind == "burn" {
        return TurnEvaluation::Committed {
            new_state: actor.state.content.clone(),
            proposed_intent: None,
        };
    }
    if kind == "increment" {
        let amount = envelope
            .payload
            .get("amount")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        let counter = actor
            .state
            .content
            .get("counter")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        return TurnEvaluation::Committed {
            new_state: json!({ "counter": counter.saturating_add(amount) }),
            proposed_intent: None,
        };
    }

    let Some(payload) = envelope.payload.get("payload") else {
        return TurnEvaluation::Faulted(FaultReason::DeterministicFault {
            message: "Invalid counter-v1 message".to_string(),
        });
    };
    let Some(capability) = capabilities
        .iter()
        .find(|capability| capability.holder_actor_id == actor.id)
    else {
        return TurnEvaluation::Faulted(FaultReason::InvalidCapabilityOperation {
            message: "Actor has no EffectPort/SubmitIntent capability".to_string(),
        });
    };
    TurnEvaluation::Committed {
        new_state: actor.state.content.clone(),
        proposed_intent: Some(ProposedIntent {
            domain_id: capability.domain_id.clone(),
            payload: payload.clone(),
            capability_id: capability.id.clone(),
        }),
    }
}

fn first_world_history(world_id: &str, domain_id: &str) -> HistoryRecord {
    let id = history_id(
        world_id,
        None,
        "CreateWorld",
        Value::String(domain_id.to_string()),
    );
    HistoryRecord {
        id,
        kind: "CreateWorld".to_string(),
        world_id: world_id.to_string(),
        parent: None,
        data: json!({ "externalDomainId": domain_id }),
    }
}

fn history_id(world_id: &str, parent: Option<&str>, kind: &str, discriminator: Value) -> String {
    semantic_id(&[
        Value::String("history".to_string()),
        Value::String(world_id.to_string()),
        parent.map_or(Value::Null, |value| Value::String(value.to_string())),
        Value::String(kind.to_string()),
        discriminator,
    ])
}

fn next_history_record(
    world: &World,
    kind: &str,
    discriminator: Value,
    data: Value,
) -> HistoryRecord {
    let id = history_id(&world.id, Some(&world.history_head), kind, discriminator);
    HistoryRecord {
        id,
        kind: kind.to_string(),
        world_id: world.id.clone(),
        parent: Some(world.history_head.clone()),
        data,
    }
}

fn install_history(world: &mut World, record: HistoryRecord) {
    world.history_head = record.id.clone();
    world.history.push(record);
}

fn fault_value(fault: &FaultReason) -> Value {
    match fault {
        FaultReason::OutOfFuel {
            required,
            available,
        } => json!({
            "kind": "OutOfFuel",
            "required": required,
            "available": available
        }),
        FaultReason::DeterministicFault { message } => {
            json!({ "kind": "DeterministicFault", "message": message })
        }
        FaultReason::InvalidCapabilityOperation { message } => {
            json!({ "kind": "InvalidCapabilityOperation", "message": message })
        }
    }
}

fn outcome_name(outcome: &EffectOutcome) -> &'static str {
    match outcome {
        EffectOutcome::Succeeded => "Succeeded",
        EffectOutcome::KnownFailure => "KnownFailure",
        EffectOutcome::Ambiguous => "Ambiguous",
    }
}

fn status_value(status: &IntentStatus) -> Value {
    match status {
        IntentStatus::Pending => json!({ "kind": "Pending" }),
        IntentStatus::Reserved { claim_id, position } => {
            json!({ "kind": "Reserved", "claimId": claim_id, "position": position })
        }
        IntentStatus::DispatchStarted { claim_id, position } => json!({
            "kind": "DispatchStarted",
            "claimId": claim_id,
            "position": position
        }),
        IntentStatus::Succeeded {
            claim_id,
            position,
            evidence_id,
        } => json!({
            "kind": "Succeeded",
            "claimId": claim_id,
            "position": position,
            "evidenceId": evidence_id
        }),
        IntentStatus::KnownFailure {
            claim_id,
            position,
            evidence_id,
        } => json!({
            "kind": "KnownFailure",
            "claimId": claim_id,
            "position": position,
            "evidenceId": evidence_id
        }),
        IntentStatus::Ambiguous {
            claim_id,
            position,
            evidence_id,
        } => json!({
            "kind": "Ambiguous",
            "claimId": claim_id,
            "position": position,
            "evidenceId": evidence_id
        }),
    }
}

fn actor_status_name(status: &ActorStatus) -> &'static str {
    match status {
        ActorStatus::Runnable => "Runnable",
        ActorStatus::Faulted => "Faulted",
    }
}

fn object_from_entries(entries: impl Iterator<Item = (String, Value)>) -> Value {
    Value::Object(entries.collect::<Map<String, Value>>())
}

#[must_use]
pub fn execution_state_hash(world: &World) -> String {
    let actors = object_from_entries(world.actors.iter().map(|(id, actor)| {
        let dead_letters = actor
            .dead_letters
            .iter()
            .map(|letter| {
                json!({
                    "envelopeId": letter.envelope_id,
                    "fault": fault_value(&letter.fault)
                })
            })
            .collect::<Vec<_>>();
        (
            id.clone(),
            json!({
                "id": actor.id,
                "definition": {
                    "kind": "counter-v1",
                    "codeHash": actor.definition.code_hash,
                    "runtimeAbiVersion": actor.definition.runtime_abi_version,
                    "supervisorId": null
                },
                "status": actor_status_name(&actor.status),
                "state": {
                    "id": actor.state.id,
                    "content": actor.state.content,
                    "previous": actor.state.previous
                },
                "inbox": actor.inbox,
                "deadLetters": dead_letters,
                "capabilityIds": actor.capability_ids
            }),
        )
    }));
    let envelopes = object_from_entries(world.envelopes.iter().map(|(id, envelope)| {
        let origin = match &envelope.origin {
            EnvelopeOrigin::ExternalObservation { observation_id, .. } => json!({
                "kind": "ExternalObservation",
                "observationId": observation_id
            }),
        };
        (
            id.clone(),
            json!({
                "id": envelope.id,
                "targetActorId": envelope.target_actor_id,
                "payload": envelope.payload,
                "origin": origin
            }),
        )
    }));
    let capabilities = object_from_entries(world.capabilities.iter().map(|(id, capability)| {
        (
            id.clone(),
            json!({
                "id": capability.id,
                "holderActorId": capability.holder_actor_id,
                "target": {
                    "kind": "EffectPort",
                    "domainId": capability.domain_id
                },
                "rights": ["SubmitIntent"],
                "parentCapabilityId": null
            }),
        )
    }));
    let intents = object_from_entries(world.intents.iter().map(|(id, intent)| {
        (
            id.clone(),
            json!({
                "id": intent.id,
                "creatorActorId": intent.creator_actor_id,
                "domainId": intent.domain_id,
                "payload": intent.payload,
                "status": status_value(&intent.status)
            }),
        )
    }));
    value_hash(&json!({
        "logicalTime": world.logical_time,
        "actors": actors,
        "envelopes": envelopes,
        "capabilities": capabilities,
        "intents": intents
    }))
}

#[must_use]
pub fn history_hash(world: &World) -> String {
    let records = world
        .history
        .iter()
        .map(|record| {
            json!({
                "id": record.id,
                "kind": record.kind,
                "worldId": record.world_id,
                "parent": record.parent,
                "data": record.data
            })
        })
        .collect::<Vec<_>>();
    value_hash(&Value::Array(records))
}

#[must_use]
pub fn world_head_hash(world: &World) -> String {
    value_hash(&json!({
        "executionStateHash": execution_state_hash(world),
        "historyHash": history_hash(world),
        "worldId": world.id,
        "parentWorldId": world.parent_world_id,
        "forkedAt": world.forked_at,
        "externalDomainId": world.external_domain_id,
        "externalCursor": world.external_cursor
    }))
}

#[must_use]
pub fn value_hash(value: &Value) -> String {
    let serialized = serde_json::to_string(value).expect("value is serializable JSON");
    let digest = Sha256::digest(serialized.as_bytes());
    let mut output = String::with_capacity(64);
    for byte in digest {
        output.push_str(&format!("{byte:02x}"));
    }
    output
}

#[must_use]
pub fn semantic_id(parts: &[Value]) -> String {
    value_hash(&Value::Array(parts.to_vec()))[..32].to_string()
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GuidedScenarioReport {
    pub system: System,
    pub stages: Vec<System>,
    pub capability_id: String,
    pub envelope_id: String,
    pub intent_id: String,
    pub outcome_evidence_id: String,
    pub after_step_branch_a_execution_hash: String,
    pub after_step_branch_b_execution_hash: String,
    pub after_step_branch_a_head_hash: String,
    pub after_step_branch_b_head_hash: String,
    pub losing_claim_error: Error,
    pub explanation: IntentExplanation,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FuelProbeReport {
    pub system: System,
    pub outcome: TurnOutcome,
}

pub fn run_guided_scenario() -> Result<GuidedScenarioReport, Error> {
    let mut system = System::new("demo-reality");
    system.insert_world(World::new("original", 0))?;
    let capability_id = system.create_actor(
        "original",
        "notifier",
        "demo-notifier-v1",
        "world-abi-v0",
        json!({ "handled": 0 }),
        "demo-reality",
    )?;
    system.append_observation(
        "request-001",
        "demo-button",
        json!({
            "kind": "emit",
            "payload": {
                "action": "light-demo-beacon",
                "message": "The selected world reached the outside boundary."
            }
        }),
    )?;
    let envelope_id = system.deliver_observation("original", "request-001", "notifier")?;
    let mut stages = vec![system.clone()];
    system.fork_world("original", "branch-a")?;
    system.fork_world("original", "branch-b")?;
    let branch_a_turn = system.step_actor("branch-a", "notifier")?;
    let branch_b_turn = system.step_actor("branch-b", "notifier")?;
    let intent_id = match (branch_a_turn, branch_b_turn) {
        (
            TurnOutcome::Committed {
                intent_ids: branch_a_ids,
            },
            TurnOutcome::Committed {
                intent_ids: branch_b_ids,
            },
        ) if branch_a_ids.len() == 1
            && branch_b_ids.len() == 1
            && branch_a_ids[0] == branch_b_ids[0] =>
        {
            branch_a_ids[0].clone()
        }
        _ => return Err(Error::MissingProvenance),
    };
    stages.push(system.clone());
    let branch_a = system.worlds.get("branch-a").ok_or(Error::UnknownWorld)?;
    let branch_b = system.worlds.get("branch-b").ok_or(Error::UnknownWorld)?;
    let after_step_branch_a_execution_hash = execution_state_hash(branch_a);
    let after_step_branch_b_execution_hash = execution_state_hash(branch_b);
    let after_step_branch_a_head_hash = world_head_hash(branch_a);
    let after_step_branch_b_head_hash = world_head_hash(branch_b);

    system.claim_effect("branch-a", &intent_id, 0)?;
    stages.push(system.clone());
    let losing_claim_error = system
        .claim_effect("branch-b", &intent_id, 0)
        .expect_err("the stale branch must not claim frontier 1");
    stages.push(system.clone());
    system.mark_dispatch_started("branch-a", &intent_id)?;
    let outcome_evidence_id = system.record_effect_outcome(
        "branch-a",
        &intent_id,
        EffectOutcome::Succeeded,
        json!({
            "adapter": "simulated-demo-adapter",
            "receipt": "demo-receipt-001"
        }),
    )?;
    let explanation = system.explain_intent("branch-a", &intent_id)?;
    stages.push(system.clone());

    Ok(GuidedScenarioReport {
        system,
        stages,
        capability_id,
        envelope_id,
        intent_id,
        outcome_evidence_id,
        after_step_branch_a_execution_hash,
        after_step_branch_b_execution_hash,
        after_step_branch_a_head_hash,
        after_step_branch_b_head_hash,
        losing_claim_error,
        explanation,
    })
}

pub fn run_fuel_probe() -> Result<FuelProbeReport, Error> {
    let mut system = System::new("demo-reality");
    system.insert_world(World::new("fuel-world", 0))?;
    system.create_actor(
        "fuel-world",
        "burner",
        "fuel-probe-v1",
        "world-abi-v0",
        json!({ "counter": 7 }),
        "demo-reality",
    )?;
    system.append_observation(
        "fuel-001",
        "m1-fuel-probe",
        json!({ "kind": "burn", "cost": 11 }),
    )?;
    system.deliver_observation("fuel-world", "fuel-001", "burner")?;
    let outcome = system.step_actor("fuel-world", "burner")?;
    Ok(FuelProbeReport { system, outcome })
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
        system
            .fork_world(original_id, source_id)
            .expect("fork source");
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
                position: race["claimedPosition"].as_u64().expect("claim position"),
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
    fn conformance_guided_actor_scenario_matches_the_reference_fixture() {
        let fixture: Value =
            serde_json::from_str(include_str!("../../../conformance/m1-portable.json"))
                .expect("valid M1 portable fixture");
        let report = run_guided_scenario().expect("guided Rust scenario");
        let derived = &fixture["derived"];
        let after_step = &fixture["afterStep"];
        let final_state = &fixture["final"];

        assert_eq!(
            report.capability_id,
            derived["capabilityId"].as_str().expect("capability id")
        );
        assert_eq!(
            report.envelope_id,
            derived["envelopeId"].as_str().expect("envelope id")
        );
        assert_eq!(
            report.intent_id,
            derived["intentId"].as_str().expect("intent id")
        );
        assert_eq!(
            report.outcome_evidence_id,
            derived["outcomeEvidenceId"]
                .as_str()
                .expect("outcome evidence id")
        );
        assert_eq!(
            report.explanation.turn_history_id,
            derived["turnHistoryId"].as_str().expect("turn history id")
        );
        assert_eq!(
            report.after_step_branch_a_execution_hash,
            after_step["branchAExecutionHash"]
                .as_str()
                .expect("branch A execution hash")
        );
        assert_eq!(
            report.after_step_branch_b_execution_hash,
            after_step["branchBExecutionHash"]
                .as_str()
                .expect("branch B execution hash")
        );
        assert_eq!(
            report.after_step_branch_a_head_hash,
            after_step["branchAHeadHash"]
                .as_str()
                .expect("branch A head hash")
        );
        assert_eq!(
            report.after_step_branch_b_head_hash,
            after_step["branchBHeadHash"]
                .as_str()
                .expect("branch B head hash")
        );
        assert_eq!(report.losing_claim_error, Error::FrontierConflict);
        assert_eq!(
            report.system.domain.current_frontier,
            final_state["frontier"].as_u64().expect("final frontier")
        );
        assert_eq!(
            report.system.claims.len() as u64,
            final_state["claimCount"].as_u64().expect("claim count")
        );
        assert_eq!(
            report.explanation.observation_id,
            final_state["observationId"]
                .as_str()
                .expect("observation id")
        );
        assert_eq!(
            report.explanation.observation_source,
            final_state["observationSource"]
                .as_str()
                .expect("observation source")
        );
        assert_eq!(report.explanation.outcome, Some(EffectOutcome::Succeeded));
        let branch_a = report.system.worlds.get("branch-a").expect("branch A");
        let branch_b = report.system.worlds.get("branch-b").expect("branch B");
        assert_eq!(
            execution_state_hash(branch_a),
            final_state["branchAExecutionHash"]
                .as_str()
                .expect("final branch A execution hash")
        );
        assert_eq!(
            execution_state_hash(branch_b),
            final_state["branchBExecutionHash"]
                .as_str()
                .expect("final branch B execution hash")
        );
        assert_eq!(
            world_head_hash(branch_a),
            final_state["branchAHeadHash"]
                .as_str()
                .expect("final branch A head hash")
        );
        assert_eq!(
            world_head_hash(branch_b),
            final_state["branchBHeadHash"]
                .as_str()
                .expect("final branch B head hash")
        );
    }

    #[test]
    fn conformance_trusted_fuel_fault_matches_the_reference_fixture() {
        let fixture: Value =
            serde_json::from_str(include_str!("../../../conformance/m1-portable.json"))
                .expect("valid M1 portable fixture");
        let expected = &fixture["fuelProbe"];
        let report = run_fuel_probe().expect("fuel probe");
        assert_eq!(
            report.outcome,
            TurnOutcome::Faulted {
                fault: FaultReason::OutOfFuel {
                    required: 11,
                    available: V0_ACTOR_TURN_FUEL,
                },
            }
        );
        let world = report.system.worlds.get("fuel-world").expect("fuel world");
        let actor = world.actors.get("burner").expect("burner");
        assert_eq!(actor.status, ActorStatus::Faulted);
        assert_eq!(
            world.logical_time,
            expected["logicalTime"].as_u64().expect("logical time")
        );
        assert_eq!(
            actor.inbox.len() as u64,
            expected["inboxLength"].as_u64().expect("inbox length")
        );
        assert_eq!(
            actor.dead_letters.len() as u64,
            expected["deadLetterCount"]
                .as_u64()
                .expect("dead letter count")
        );
        assert_eq!(
            world.intents.len() as u64,
            expected["intentCount"].as_u64().expect("intent count")
        );
        assert_eq!(actor.state.content, expected["stateContent"]);
        assert_eq!(
            execution_state_hash(world),
            expected["executionHash"]
                .as_str()
                .expect("fuel execution hash")
        );
        assert_eq!(
            world_head_hash(world),
            expected["worldHeadHash"].as_str().expect("fuel head hash")
        );
    }

    #[test]
    fn missing_effect_capability_faults_without_an_intent() {
        let mut system = System::new("demo-reality");
        system
            .insert_world(World::new("world", 0))
            .expect("insert world");
        let capability_id = system
            .create_actor(
                "world",
                "actor",
                "actor-v1",
                "world-abi-v0",
                json!({ "counter": 0 }),
                "demo-reality",
            )
            .expect("create actor");
        system
            .append_observation(
                "observation",
                "test",
                json!({ "kind": "emit", "payload": { "operation": "denied" } }),
            )
            .expect("append observation");
        system
            .deliver_observation("world", "observation", "actor")
            .expect("deliver observation");
        system
            .worlds
            .get_mut("world")
            .expect("world")
            .actors
            .get_mut("actor")
            .expect("actor")
            .capability_ids
            .clear();

        assert_eq!(
            system.step_actor("world", "actor"),
            Ok(TurnOutcome::Faulted {
                fault: FaultReason::InvalidCapabilityOperation {
                    message: "Actor has no EffectPort/SubmitIntent capability".to_string(),
                },
            })
        );
        let world = system.worlds.get("world").expect("world");
        assert_eq!(world.logical_time, 1);
        assert!(world.intents.is_empty());
        let actor = world.actors.get("actor").expect("actor");
        assert!(actor.inbox.is_empty());
        assert_eq!(actor.dead_letters.len(), 1);
        assert_eq!(actor.status, ActorStatus::Faulted);
        assert!(world.capabilities.contains_key(&capability_id));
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
