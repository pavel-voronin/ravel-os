import {
  evaluateActor,
  turnPrngSeed,
  V0_ACTOR_TURN_FUEL,
} from "./actor-machine.ts";
import { canonicalize, InvalidJsonValue, semanticId } from "./canonical-hash.ts";
import type { Command } from "./commands.ts";
import { assertSystemInvariants } from "./invariants.ts";
import {
  assertCommandShape,
  hasOwnDataProperty,
  isKnownCommandKind,
  ownCommandKind,
  SchemaViolation,
} from "./runtime-schema.ts";
import {
  cloneSystemState,
  type Actor,
  type CapabilityId,
  type EffectIntent,
  type EvidenceId,
  type ExternalEvidence,
  type HistoryId,
  type HistoryRecord,
  type IntentId,
  type JsonValue,
  type SystemState,
  type World,
} from "./state.ts";

export interface Applied {
  readonly kind: "Applied";
  readonly state: SystemState;
  readonly records: readonly string[];
}

export interface Rejected {
  readonly kind: "Rejected";
  readonly reason: string;
}

export type ApplyResult = Applied | Rejected;

function reject(reason: string): Rejected {
  return { kind: "Rejected", reason };
}

function historyId(
  worldId: string,
  parent: HistoryId | null,
  kind: HistoryRecord["kind"],
  discriminator: JsonValue,
): HistoryId {
  return semanticId("history", worldId, parent, kind, discriminator);
}

function installHistory(
  state: SystemState,
  world: World,
  kind: HistoryRecord["kind"],
  discriminator: JsonValue,
  data: JsonValue,
): HistoryId {
  const id = historyId(world.id, world.historyHead, kind, discriminator);
  if (state.historyRecords[id]) throw new Error(`Duplicate history record ${id}`);
  state.historyRecords[id] = {
    id,
    kind,
    worldId: world.id,
    parent: world.historyHead,
    data,
  };
  world.history.push(id);
  world.historyHead = id;
  return id;
}

function finish(state: SystemState, records: readonly string[]): Applied {
  assertSystemInvariants(state);
  return { kind: "Applied", state, records };
}

function findWorld(state: SystemState, worldId: string): World | Rejected {
  return state.worlds[worldId] ?? reject(`Unknown world: ${worldId}`);
}

function isRejected(value: World | Rejected): value is Rejected {
  return "kind" in value && value.kind === "Rejected";
}

function capId(actorId: string, kind: string, target: string): CapabilityId {
  return semanticId("capability", actorId, kind, target);
}

export function apply(input: SystemState, command: Command): ApplyResult {
  try {
    canonicalize(command);
  } catch (error) {
    if (error instanceof InvalidJsonValue) return reject("InvalidJsonValue");
    throw error;
  }

  const kind = ownCommandKind(command);
  if (kind === undefined || !isKnownCommandKind(kind)) {
    return reject(`UnknownCommand:${String(kind)}`);
  }
  if (kind === "step_actor" && hasOwnDataProperty(command, "fuel")) {
    return reject("CallerControlledFuel");
  }
  try {
    assertCommandShape(command);
  } catch (error) {
    if (error instanceof SchemaViolation) return reject("InvalidCommand");
    throw error;
  }

  const state = cloneSystemState(input);

  switch (command.kind) {
    case "create_world": {
      if (state.worlds[command.worldId]) return reject("WorldAlreadyExists");
      const domain =
        state.externalDomains[command.externalDomainId] ??
        (state.externalDomains[command.externalDomainId] = {
          id: command.externalDomainId,
          currentFrontier: 0,
        });
      const firstHistory = historyId(
        command.worldId,
        null,
        "CreateWorld",
        command.externalDomainId,
      );
      state.historyRecords[firstHistory] = {
        id: firstHistory,
        kind: "CreateWorld",
        worldId: command.worldId,
        parent: null,
        data: { externalDomainId: command.externalDomainId },
      };
      state.worlds[command.worldId] = {
        id: command.worldId,
        parentWorldId: null,
        forkedAt: null,
        externalDomainId: command.externalDomainId,
        externalCursor: domain.currentFrontier,
        logicalTime: 0,
        actors: {},
        envelopes: {},
        capabilities: {},
        intents: {},
        history: [firstHistory],
        historyHead: firstHistory,
      };
      return finish(state, [firstHistory]);
    }

    case "create_actor": {
      const world = findWorld(state, command.worldId);
      if (isRejected(world)) return world;
      if (world.actors[command.actorId]) return reject("ActorAlreadyExists");
      if (
        command.definition.supervisorId !== null &&
        !world.actors[command.definition.supervisorId]
      ) {
        return reject("UnknownSupervisor");
      }
      for (const target of command.sendTargets) {
        if (!world.actors[target]) return reject(`UnknownSendTarget:${target}`);
      }
      if (
        command.effectDomainId !== null &&
        command.effectDomainId !== world.externalDomainId
      ) {
        return reject("EffectDomainOutsideWorld");
      }

      const actorHistory = installHistory(
        state,
        world,
        "CreateActor",
        command.actorId,
        {
          actorId: command.actorId,
          definition: {
            kind: command.definition.kind,
            codeHash: command.definition.codeHash,
            runtimeAbiVersion: command.definition.runtimeAbiVersion,
            supervisorId: command.definition.supervisorId,
          },
        },
      );
      const actor: Actor = {
        id: command.actorId,
        definition: command.definition,
        status: "Runnable",
        state: {
          id: semanticId("actor-state", command.actorId, "bootstrap"),
          content: command.initialState,
          previous: null,
          createdBy: actorHistory,
        },
        inbox: [],
        deadLetters: [],
        capabilityIds: [],
      };
      world.actors[actor.id] = actor;

      if (command.effectDomainId !== null) {
        const id = capId(actor.id, "effect", command.effectDomainId);
        world.capabilities[id] = {
          id,
          worldDomain: world.id,
          holderActorId: actor.id,
          target: { kind: "EffectPort", domainId: command.effectDomainId },
          rights: ["SubmitIntent"],
          parentCapabilityId: null,
          createdBy: actorHistory,
        };
        actor.capabilityIds.push(id);
      }
      for (const targetActorId of command.sendTargets) {
        const id = capId(actor.id, "send", targetActorId);
        world.capabilities[id] = {
          id,
          worldDomain: world.id,
          holderActorId: actor.id,
          target: { kind: "ActorEndpoint", actorId: targetActorId },
          rights: ["Send"],
          parentCapabilityId: null,
          createdBy: actorHistory,
        };
        actor.capabilityIds.push(id);
      }
      return finish(state, [actorHistory]);
    }

    case "append_observation": {
      if (state.observations[command.observationId]) {
        return reject("ObservationAlreadyExists");
      }
      const evidenceId: EvidenceId = semanticId(
        "evidence",
        "observation",
        command.observationId,
      );
      state.evidence.push({
        id: evidenceId,
        kind: "Observation",
        observationId: command.observationId,
        source: command.source,
      });
      state.observations[command.observationId] = {
        id: command.observationId,
        source: command.source,
        payload: command.payload,
        evidenceId,
      };
      return finish(state, [evidenceId]);
    }

    case "deliver_observation": {
      const world = findWorld(state, command.worldId);
      if (isRejected(world)) return world;
      const actor = world.actors[command.actorId];
      if (!actor) return reject("UnknownActor");
      const observation = state.observations[command.observationId];
      if (!observation) return reject("UnknownObservation");
      const messageId = semanticId(
        "external-delivery",
        observation.id,
        actor.id,
      );
      if (world.envelopes[messageId]) return reject("ObservationAlreadyDelivered");
      const deliveryHistory = installHistory(
        state,
        world,
        "DeliverObservation",
        messageId,
        {
          observationId: observation.id,
          actorId: actor.id,
          messageId,
        },
      );
      world.envelopes[messageId] = {
        id: messageId,
        targetActorId: actor.id,
        payload: observation.payload,
        origin: {
          kind: "ExternalObservation",
          observationId: observation.id,
          deliveryHistory,
        },
      };
      actor.inbox.push(messageId);
      return finish(state, [deliveryHistory, messageId]);
    }

    case "step_actor": {
      const world = findWorld(state, command.worldId);
      if (isRejected(world)) return world;
      const actor = world.actors[command.actorId];
      if (!actor) return reject("UnknownActor");
      if (actor.status !== "Runnable") return reject("ActorNotRunnable");
      const messageId = actor.inbox[0];
      if (!messageId) return reject("InboxEmpty");
      const envelope = world.envelopes[messageId];
      if (!envelope) throw new Error(`Missing envelope ${messageId}`);
      const capabilityView = actor.capabilityIds.map((id) => {
        const capability = world.capabilities[id];
        if (!capability) throw new Error(`Missing capability ${id}`);
        return capability;
      });
      const result = evaluateActor(actor.definition, {
        actorId: actor.id,
        actorCodeHash: actor.definition.codeHash,
        runtimeAbiVersion: actor.definition.runtimeAbiVersion,
        durableState: actor.state.content,
        inputEnvelope: envelope,
        capabilityView,
        logicalTime: world.logicalTime,
        prngSeed: turnPrngSeed(actor.id, envelope.id, world.logicalTime),
        fuel: V0_ACTOR_TURN_FUEL,
        configuration: {
          sequencer: "single-v0",
          fuelPolicy: `fixed-v0:${V0_ACTOR_TURN_FUEL}`,
        },
      });

      const turnKind =
        result.kind === "Committed" ? "ActorTurnCommitted" : "ActorTurnFaulted";
      const turnHistoryId = historyId(world.id, world.historyHead, turnKind, messageId);
      actor.inbox.shift();

      if (result.kind === "Fault") {
        actor.status = "Faulted";
        actor.deadLetters.push({
          envelopeId: messageId,
          fault: result.fault,
          faultHistory: turnHistoryId,
        });
        const supervisorMessageIds: string[] = [];
        const supervisorId = actor.definition.supervisorId;
        if (supervisorId !== null) {
          const supervisor = world.actors[supervisorId];
          if (!supervisor) throw new Error(`Missing supervisor ${supervisorId}`);
          const supervisorMessageId = semanticId(
            "fault-notification",
            actor.id,
            messageId,
          );
          world.envelopes[supervisorMessageId] = {
            id: supervisorMessageId,
            targetActorId: supervisor.id,
            payload: {
              kind: "actor_fault",
              actorId: actor.id,
              envelopeId: messageId,
              reason: result.fault as unknown as JsonValue,
            },
            origin: {
              kind: "SystemFault",
              faultHistory: turnHistoryId,
              failedEnvelopeId: messageId,
            },
          };
          supervisor.inbox.push(supervisorMessageId);
          supervisorMessageIds.push(supervisorMessageId);
        }
        state.historyRecords[turnHistoryId] = {
          id: turnHistoryId,
          kind: "ActorTurnFaulted",
          worldId: world.id,
          parent: world.historyHead,
          data: {
            actorId: actor.id,
            envelopeId: messageId,
            stateBefore: actor.state.id,
            fault: result.fault as unknown as JsonValue,
            supervisorMessageIds,
          },
        };
        world.history.push(turnHistoryId);
        world.historyHead = turnHistoryId;
        world.logicalTime += 1;
        return finish(state, [turnHistoryId, ...supervisorMessageIds]);
      }

      const previousState = actor.state;
      const newStateId = semanticId("actor-state", actor.id, messageId, "result");
      actor.state = {
        id: newStateId,
        content: result.delta.newState,
        previous: previousState.id,
        createdBy: turnHistoryId,
      };
      const outgoingMessageIds: string[] = [];
      result.delta.outgoingMessages.forEach((outgoing, index) => {
        const target = world.actors[outgoing.targetActorId];
        if (!target) throw new Error(`Evaluator targeted missing actor`);
        const message = semanticId(
          "actor-output",
          actor.id,
          messageId,
          "message",
          index,
        );
        world.envelopes[message] = {
          id: message,
          targetActorId: target.id,
          payload: outgoing.payload,
          origin: {
            kind: "ActorTurn",
            turnHistory: turnHistoryId,
            senderActorId: actor.id,
          },
        };
        target.inbox.push(message);
        outgoingMessageIds.push(message);
      });
      const intentIds: IntentId[] = [];
      result.delta.effectIntents.forEach((proposed, index) => {
        const intentId = semanticId(
          "actor-output",
          actor.id,
          messageId,
          "intent",
          index,
        );
        const intent: EffectIntent = {
          id: intentId,
          creatorActorId: actor.id,
          creatorHistory: turnHistoryId,
          domainId: proposed.domainId,
          payload: proposed.payload,
          status: { kind: "Pending" },
        };
        world.intents[intentId] = intent;
        intentIds.push(intentId);
      });
      state.historyRecords[turnHistoryId] = {
        id: turnHistoryId,
        kind: "ActorTurnCommitted",
        worldId: world.id,
        parent: world.historyHead,
        data: {
          actorId: actor.id,
          envelopeId: messageId,
          stateBefore: previousState.id,
          stateAfter: newStateId,
          outgoingMessageIds,
          intentIds,
          capabilitiesUsed: [
            ...new Set([
              ...result.delta.outgoingMessages.map(
                (message) => message.capabilityUsed,
              ),
              ...result.delta.effectIntents.map(
                (intent) => intent.capabilityUsed,
              ),
            ]),
          ],
        },
      };
      world.history.push(turnHistoryId);
      world.historyHead = turnHistoryId;
      world.logicalTime += 1;
      return finish(state, [
        turnHistoryId,
        newStateId,
        ...outgoingMessageIds,
        ...intentIds,
      ]);
    }

    case "fork_world": {
      if (state.worlds[command.childWorldId]) return reject("WorldAlreadyExists");
      const source = findWorld(state, command.sourceWorldId);
      if (isRejected(source)) return source;
      const child = structuredClone(source);
      Object.defineProperties(child, {
        id: { value: command.childWorldId, enumerable: true, writable: false },
        parentWorldId: {
          value: source.id,
          enumerable: true,
          writable: false,
        },
      });
      const forkHistory = historyId(
        command.childWorldId,
        source.historyHead,
        "ForkWorld",
        source.id,
      );
      Object.defineProperty(child, "forkedAt", {
        value: forkHistory,
        enumerable: true,
        writable: false,
      });
      for (const [id, capability] of Object.entries(child.capabilities)) {
        child.capabilities[id] = {
          ...capability,
          worldDomain: child.id,
        };
      }
      state.historyRecords[forkHistory] = {
        id: forkHistory,
        kind: "ForkWorld",
        worldId: child.id,
        parent: source.historyHead,
        data: { sourceWorldId: source.id },
      };
      child.history.push(forkHistory);
      child.historyHead = forkHistory;
      state.worlds[child.id] = child;
      return finish(state, [forkHistory]);
    }

    case "claim_effect": {
      const world = findWorld(state, command.worldId);
      if (isRejected(world)) return world;
      const intent = world.intents[command.intentId];
      if (!intent) return reject("UnknownIntent");
      if (intent.status.kind !== "Pending") return reject("IntentNotPending");
      const domain = state.externalDomains[intent.domainId];
      if (!domain) return reject("UnknownExternalDomain");
      if (
        world.externalCursor !== command.expectedFrontier ||
        domain.currentFrontier !== command.expectedFrontier
      ) {
        return reject("FrontierConflict");
      }
      const position = command.expectedFrontier + 1;
      const claimId = semanticId("claim", domain.id, position);
      if (state.claims[claimId]) return reject("ClaimAlreadyExists");
      const claimHistory = installHistory(
        state,
        world,
        "ClaimEffect",
        claimId,
        { intentId: intent.id, claimId, position, domainId: domain.id },
      );
      state.claims[claimId] = {
        id: claimId,
        domainId: domain.id,
        position,
        worldId: world.id,
        intentId: intent.id,
        createdBy: claimHistory,
      };
      domain.currentFrontier = position;
      world.externalCursor = position;
      intent.status = { kind: "Reserved", claimId, position };
      return finish(state, [claimHistory, claimId]);
    }

    case "mark_dispatch_started": {
      const world = findWorld(state, command.worldId);
      if (isRejected(world)) return world;
      const intent = world.intents[command.intentId];
      if (!intent) return reject("UnknownIntent");
      if (intent.status.kind !== "Reserved") return reject("IntentNotReserved");
      const { claimId, position } = intent.status;
      const claim = state.claims[claimId];
      if (!claim) return reject("UnknownClaim");
      if (
        claim.worldId !== world.id ||
        claim.intentId !== intent.id ||
        claim.domainId !== intent.domainId ||
        claim.position !== position
      ) {
        return reject("ClaimOwnershipMismatch");
      }
      const dispatchHistory = installHistory(
        state,
        world,
        "DispatchStarted",
        claimId,
        { intentId: intent.id, claimId, position },
      );
      intent.status = { kind: "DispatchStarted", claimId, position };
      return finish(state, [dispatchHistory]);
    }

    case "record_effect_outcome": {
      const world = findWorld(state, command.worldId);
      if (isRejected(world)) return world;
      const intent = world.intents[command.intentId];
      if (!intent) return reject("UnknownIntent");
      if (intent.status.kind !== "DispatchStarted") {
        return reject("DispatchNotStarted");
      }
      const { claimId, position } = intent.status;
      const claim = state.claims[claimId];
      if (!claim) return reject("UnknownClaim");
      if (
        claim.worldId !== world.id ||
        claim.intentId !== intent.id ||
        claim.domainId !== intent.domainId ||
        claim.position !== position
      ) {
        return reject("ClaimOwnershipMismatch");
      }
      if (
        state.evidence.some(
          (entry) => entry.kind === "EffectOutcome" && entry.claimId === claimId,
        )
      ) {
        return reject("OutcomeAlreadyRecorded");
      }
      const evidenceId = semanticId("effect-outcome", claimId, command.outcome);
      const evidence: ExternalEvidence = {
        id: evidenceId,
        kind: "EffectOutcome",
        claimId,
        outcome: command.outcome,
        detail: command.detail,
      };
      state.evidence.push(evidence);
      const outcomeHistory = installHistory(
        state,
        world,
        "EffectOutcome",
        evidenceId,
        {
          intentId: intent.id,
          claimId,
          outcome: command.outcome,
          evidenceId,
        },
      );
      intent.status = {
        kind: command.outcome,
        claimId,
        position,
        evidenceId,
      };
      return finish(state, [outcomeHistory, evidenceId]);
    }

    case "declare_external_evidence": {
      const evidenceId = semanticId(
        "operator-declaration",
        command.statement,
        command.detail,
        state.evidence.length,
      );
      state.evidence.push({
        id: evidenceId,
        kind: "OperatorDeclaration",
        statement: command.statement,
        detail: command.detail,
      });
      return finish(state, [evidenceId]);
    }
    default:
      return reject(
        `UnknownCommand:${String((command as { readonly kind?: unknown }).kind)}`,
      );
  }
}
