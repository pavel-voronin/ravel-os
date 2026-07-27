import {
  evaluateActor,
  turnPrngSeed,
  V0_ACTOR_TURN_FUEL,
} from "./actor-machine.ts";
import {
  InvalidJsonValue,
  semanticId,
  snapshotCanonicalJson,
} from "./canonical-hash.ts";
import type { Command } from "./commands.ts";
import {
  assertSystemInvariants,
  InvariantViolation,
} from "./invariants.ts";
import {
  appendOwnArrayValue,
  concatOwnArrays,
  ownArrayForEach,
  ownArrayLength,
  ownArrayMap,
  ownArraySome,
  ownArrayValue,
  removeFirstOwnArrayValue,
  uniqueOwnArray,
} from "./own-array.ts";
import {
  assertCommandShape,
  hasOwnDataProperty,
  isKnownCommandKind,
  ownCommandKind,
  ownDataProperty,
  ownRecordValue,
  SchemaViolation,
  setOwnRecordValue,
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
  type WorldCapability,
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
  if (ownRecordValue(state.historyRecords, id)) {
    throw new Error(`Duplicate history record ${id}`);
  }
  setOwnRecordValue(state.historyRecords, id, {
    id,
    kind,
    worldId: world.id,
    parent: world.historyHead,
    data,
  });
  appendOwnArrayValue(world.history, id);
  world.historyHead = id;
  return id;
}

function finish(state: SystemState, records: readonly string[]): Applied {
  assertSystemInvariants(state);
  return { kind: "Applied", state, records };
}

function findWorld(state: SystemState, worldId: string): World | Rejected {
  return ownRecordValue(state.worlds, worldId) ??
    reject(`Unknown world: ${worldId}`);
}

function isRejected(value: World | Rejected): value is Rejected {
  return ownDataProperty(value, "kind") === "Rejected";
}

function capId(actorId: string, kind: string, target: string): CapabilityId {
  return semanticId("capability", actorId, kind, target);
}

export function apply(
  input: SystemState,
  untrustedCommand: Command,
): ApplyResult {
  let command: Command;
  try {
    command = snapshotCanonicalJson(untrustedCommand) as unknown as Command;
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

  try {
    assertSystemInvariants(input);
  } catch (error) {
    if (error instanceof InvariantViolation) {
      return reject("InvalidSystemState");
    }
    throw error;
  }

  const state = cloneSystemState(input);

  switch (command.kind) {
    case "create_world": {
      if (ownRecordValue(state.worlds, command.worldId)) {
        return reject("WorldAlreadyExists");
      }
      let domain = ownRecordValue(
        state.externalDomains,
        command.externalDomainId,
      );
      if (!domain) {
        domain = {
          id: command.externalDomainId,
          currentFrontier: 0,
        };
        setOwnRecordValue(
          state.externalDomains,
          command.externalDomainId,
          domain,
        );
      }
      const firstHistory = historyId(
        command.worldId,
        null,
        "CreateWorld",
        command.externalDomainId,
      );
      setOwnRecordValue(state.historyRecords, firstHistory, {
        id: firstHistory,
        kind: "CreateWorld",
        worldId: command.worldId,
        parent: null,
        data: { externalDomainId: command.externalDomainId },
      });
      setOwnRecordValue(state.worlds, command.worldId, {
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
      });
      return finish(state, [firstHistory]);
    }

    case "create_actor": {
      const world = findWorld(state, command.worldId);
      if (isRejected(world)) return world;
      if (ownRecordValue(world.actors, command.actorId)) {
        return reject("ActorAlreadyExists");
      }
      if (
        command.definition.supervisorId !== null &&
        !ownRecordValue(world.actors, command.definition.supervisorId)
      ) {
        return reject("UnknownSupervisor");
      }
      let unknownSendTarget: string | null = null;
      ownArrayForEach(command.sendTargets, (target) => {
        if (!ownRecordValue(world.actors, target)) {
          unknownSendTarget ??= target;
        }
      });
      if (unknownSendTarget !== null) {
        return reject(`UnknownSendTarget:${unknownSendTarget}`);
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
      setOwnRecordValue(world.actors, actor.id, actor);

      if (command.effectDomainId !== null) {
        const id = capId(actor.id, "effect", command.effectDomainId);
        setOwnRecordValue(world.capabilities, id, {
          id,
          worldDomain: world.id,
          holderActorId: actor.id,
          target: { kind: "EffectPort", domainId: command.effectDomainId },
          rights: ["SubmitIntent"],
          parentCapabilityId: null,
          createdBy: actorHistory,
        });
        appendOwnArrayValue(actor.capabilityIds, id);
      }
      ownArrayForEach(command.sendTargets, (targetActorId) => {
        const id = capId(actor.id, "send", targetActorId);
        setOwnRecordValue(world.capabilities, id, {
          id,
          worldDomain: world.id,
          holderActorId: actor.id,
          target: { kind: "ActorEndpoint", actorId: targetActorId },
          rights: ["Send"],
          parentCapabilityId: null,
          createdBy: actorHistory,
        });
        appendOwnArrayValue(actor.capabilityIds, id);
      });
      return finish(state, [actorHistory]);
    }

    case "append_observation": {
      if (ownRecordValue(state.observations, command.observationId)) {
        return reject("ObservationAlreadyExists");
      }
      const evidenceId: EvidenceId = semanticId(
        "evidence",
        "observation",
        command.observationId,
      );
      appendOwnArrayValue(state.evidence, {
        id: evidenceId,
        kind: "Observation",
        observationId: command.observationId,
        source: command.source,
      });
      setOwnRecordValue(state.observations, command.observationId, {
        id: command.observationId,
        source: command.source,
        payload: command.payload,
        evidenceId,
      });
      return finish(state, [evidenceId]);
    }

    case "deliver_observation": {
      const world = findWorld(state, command.worldId);
      if (isRejected(world)) return world;
      const actor = ownRecordValue(world.actors, command.actorId);
      if (!actor) return reject("UnknownActor");
      const observation = ownRecordValue(
        state.observations,
        command.observationId,
      );
      if (!observation) return reject("UnknownObservation");
      const messageId = semanticId(
        "external-delivery",
        observation.id,
        actor.id,
      );
      if (ownRecordValue(world.envelopes, messageId)) {
        return reject("ObservationAlreadyDelivered");
      }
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
      setOwnRecordValue(world.envelopes, messageId, {
        id: messageId,
        targetActorId: actor.id,
        payload: observation.payload,
        origin: {
          kind: "ExternalObservation",
          observationId: observation.id,
          deliveryHistory,
        },
      });
      appendOwnArrayValue(actor.inbox, messageId);
      return finish(state, [deliveryHistory, messageId]);
    }

    case "step_actor": {
      const world = findWorld(state, command.worldId);
      if (isRejected(world)) return world;
      const actor = ownRecordValue(world.actors, command.actorId);
      if (!actor) return reject("UnknownActor");
      if (actor.status !== "Runnable") return reject("ActorNotRunnable");
      if (world.logicalTime === Number.MAX_SAFE_INTEGER) {
        return reject("LogicalTimeExhausted");
      }
      const messageId =
        ownArrayLength(actor.inbox) === 0
          ? undefined
          : ownArrayValue(actor.inbox, 0);
      if (!messageId) return reject("InboxEmpty");
      const envelope = ownRecordValue(world.envelopes, messageId);
      if (!envelope) throw new Error(`Missing envelope ${messageId}`);
      const capabilityView = ownArrayMap(actor.capabilityIds, (id) => {
        const capability = ownRecordValue(world.capabilities, id);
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
      removeFirstOwnArrayValue(actor.inbox);

      if (result.kind === "Fault") {
        actor.status = "Faulted";
        appendOwnArrayValue(actor.deadLetters, {
          envelopeId: messageId,
          fault: result.fault,
          faultHistory: turnHistoryId,
        });
        const supervisorMessageIds: string[] = [];
        const supervisorId = actor.definition.supervisorId;
        if (supervisorId !== null) {
          const supervisor = ownRecordValue(world.actors, supervisorId);
          if (!supervisor) throw new Error(`Missing supervisor ${supervisorId}`);
          const supervisorMessageId = semanticId(
            "fault-notification",
            actor.id,
            messageId,
          );
          setOwnRecordValue(world.envelopes, supervisorMessageId, {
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
          });
          appendOwnArrayValue(supervisor.inbox, supervisorMessageId);
          appendOwnArrayValue(supervisorMessageIds, supervisorMessageId);
        }
        setOwnRecordValue(state.historyRecords, turnHistoryId, {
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
        });
        appendOwnArrayValue(world.history, turnHistoryId);
        world.historyHead = turnHistoryId;
        world.logicalTime += 1;
        return finish(
          state,
          concatOwnArrays([turnHistoryId], supervisorMessageIds),
        );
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
      ownArrayForEach(
        result.delta.outgoingMessages,
        (outgoing, index) => {
          const target = ownRecordValue(world.actors, outgoing.targetActorId);
          if (!target) throw new Error(`Evaluator targeted missing actor`);
          const message = semanticId(
            "actor-output",
            actor.id,
            messageId,
            "message",
            index,
          );
          setOwnRecordValue(world.envelopes, message, {
            id: message,
            targetActorId: target.id,
            payload: outgoing.payload,
            origin: {
              kind: "ActorTurn",
              turnHistory: turnHistoryId,
              senderActorId: actor.id,
            },
          });
          appendOwnArrayValue(target.inbox, message);
          appendOwnArrayValue(outgoingMessageIds, message);
        },
      );
      const intentIds: IntentId[] = [];
      ownArrayForEach(result.delta.effectIntents, (proposed, index) => {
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
        setOwnRecordValue(world.intents, intentId, intent);
        appendOwnArrayValue(intentIds, intentId);
      });
      const capabilitiesUsed: CapabilityId[] = [];
      ownArrayForEach(result.delta.outgoingMessages, (message) => {
        appendOwnArrayValue(capabilitiesUsed, message.capabilityUsed);
      });
      ownArrayForEach(result.delta.effectIntents, (intent) => {
        appendOwnArrayValue(capabilitiesUsed, intent.capabilityUsed);
      });
      setOwnRecordValue(state.historyRecords, turnHistoryId, {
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
          capabilitiesUsed: uniqueOwnArray(capabilitiesUsed),
        },
      });
      appendOwnArrayValue(world.history, turnHistoryId);
      world.historyHead = turnHistoryId;
      world.logicalTime += 1;
      return finish(
        state,
        concatOwnArrays(
          [turnHistoryId, newStateId],
          outgoingMessageIds,
          intentIds,
        ),
      );
    }

    case "fork_world": {
      if (ownRecordValue(state.worlds, command.childWorldId)) {
        return reject("WorldAlreadyExists");
      }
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
      ownArrayForEach(Object.entries(child.capabilities), (pair) => {
        const id = ownArrayValue(pair, 0) as string;
        const capability = ownArrayValue(pair, 1) as WorldCapability;
        setOwnRecordValue(child.capabilities, id, {
          ...capability,
          worldDomain: child.id,
        });
      });
      setOwnRecordValue(state.historyRecords, forkHistory, {
        id: forkHistory,
        kind: "ForkWorld",
        worldId: child.id,
        parent: source.historyHead,
        data: { sourceWorldId: source.id },
      });
      appendOwnArrayValue(child.history, forkHistory);
      child.historyHead = forkHistory;
      setOwnRecordValue(state.worlds, child.id, child);
      return finish(state, [forkHistory]);
    }

    case "claim_effect": {
      const world = findWorld(state, command.worldId);
      if (isRejected(world)) return world;
      const intent = ownRecordValue(world.intents, command.intentId);
      if (!intent) return reject("UnknownIntent");
      if (intent.status.kind !== "Pending") return reject("IntentNotPending");
      const domain = ownRecordValue(state.externalDomains, intent.domainId);
      if (!domain) return reject("UnknownExternalDomain");
      if (
        world.externalCursor !== command.expectedFrontier ||
        domain.currentFrontier !== command.expectedFrontier
      ) {
        return reject("FrontierConflict");
      }
      if (command.expectedFrontier === Number.MAX_SAFE_INTEGER) {
        return reject("FrontierExhausted");
      }
      const position = command.expectedFrontier + 1;
      const claimId = semanticId("claim", domain.id, position);
      if (ownRecordValue(state.claims, claimId)) {
        return reject("ClaimAlreadyExists");
      }
      const claimHistory = installHistory(
        state,
        world,
        "ClaimEffect",
        claimId,
        { intentId: intent.id, claimId, position, domainId: domain.id },
      );
      setOwnRecordValue(state.claims, claimId, {
        id: claimId,
        domainId: domain.id,
        position,
        worldId: world.id,
        intentId: intent.id,
        createdBy: claimHistory,
      });
      domain.currentFrontier = position;
      world.externalCursor = position;
      intent.status = { kind: "Reserved", claimId, position };
      return finish(state, [claimHistory, claimId]);
    }

    case "mark_dispatch_started": {
      const world = findWorld(state, command.worldId);
      if (isRejected(world)) return world;
      const intent = ownRecordValue(world.intents, command.intentId);
      if (!intent) return reject("UnknownIntent");
      if (intent.status.kind !== "Reserved") return reject("IntentNotReserved");
      const { claimId, position } = intent.status;
      const claim = ownRecordValue(state.claims, claimId);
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
      const intent = ownRecordValue(world.intents, command.intentId);
      if (!intent) return reject("UnknownIntent");
      if (intent.status.kind !== "DispatchStarted") {
        return reject("DispatchNotStarted");
      }
      const { claimId, position } = intent.status;
      const claim = ownRecordValue(state.claims, claimId);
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
        ownArraySome(
          state.evidence,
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
      appendOwnArrayValue(state.evidence, evidence);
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
        ownArrayLength(state.evidence),
      );
      appendOwnArrayValue(state.evidence, {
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
