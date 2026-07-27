import { apply } from "../model/apply.ts";
import {
  executionStateHash,
  worldHeadHash,
} from "../model/canonical-hash.ts";
import { explainIntent } from "../model/explain.ts";
import type { Command } from "../model/commands.ts";
import {
  emptySystemState,
  type ActorDefinition,
  type SystemState,
} from "../model/state.ts";

const actorDefinition: ActorDefinition = {
  kind: "counter-v1",
  codeHash: "demo-notifier-v1",
  runtimeAbiVersion: "world-abi-v0",
  supervisorId: null,
};

function applied(state: SystemState, command: Command): SystemState {
  const result = apply(state, command);
  if (result.kind === "Rejected") {
    throw new Error(`${command.kind} rejected: ${result.reason}`);
  }
  return result.state;
}

function onlyIntentId(state: SystemState, worldId: string): string {
  const intentId = Object.keys(state.worlds[worldId]?.intents ?? {})[0];
  if (!intentId) throw new Error(`${worldId} has no intent`);
  return intentId;
}

export function m1PortableProjection() {
  let state = emptySystemState();
  state = applied(state, {
    kind: "create_world",
    worldId: "original",
    externalDomainId: "demo-reality",
  });
  state = applied(state, {
    kind: "create_actor",
    worldId: "original",
    actorId: "notifier",
    definition: actorDefinition,
    initialState: { handled: 0 },
    effectDomainId: "demo-reality",
    sendTargets: [],
  });
  state = applied(state, {
    kind: "append_observation",
    observationId: "request-001",
    source: "demo-button",
    payload: {
      kind: "emit",
      payload: {
        action: "light-demo-beacon",
        message: "The selected world reached the outside boundary.",
      },
    },
  });
  state = applied(state, {
    kind: "deliver_observation",
    worldId: "original",
    observationId: "request-001",
    actorId: "notifier",
  });
  state = applied(state, {
    kind: "fork_world",
    sourceWorldId: "original",
    childWorldId: "branch-a",
  });
  state = applied(state, {
    kind: "fork_world",
    sourceWorldId: "original",
    childWorldId: "branch-b",
  });
  state = applied(state, {
    kind: "step_actor",
    worldId: "branch-a",
    actorId: "notifier",
  });
  state = applied(state, {
    kind: "step_actor",
    worldId: "branch-b",
    actorId: "notifier",
  });

  const branchAAfterStep = state.worlds["branch-a"];
  const branchBAfterStep = state.worlds["branch-b"];
  if (!branchAAfterStep || !branchBAfterStep) {
    throw new Error("portable fixture branches are missing");
  }
  const afterStep = {
    branchAExecutionHash: executionStateHash(branchAAfterStep),
    branchBExecutionHash: executionStateHash(branchBAfterStep),
    branchAHeadHash: worldHeadHash(state, "branch-a"),
    branchBHeadHash: worldHeadHash(state, "branch-b"),
  };
  const intentId = onlyIntentId(state, "branch-a");
  const capabilityId = branchAAfterStep.actors["notifier"]?.capabilityIds[0];
  const envelopeId = Object.keys(branchAAfterStep.envelopes)[0];
  if (!capabilityId || !envelopeId) {
    throw new Error("portable fixture derivations are missing");
  }

  state = applied(state, {
    kind: "claim_effect",
    worldId: "branch-a",
    intentId,
    expectedFrontier: 0,
  });
  const losingClaim = apply(state, {
    kind: "claim_effect",
    worldId: "branch-b",
    intentId,
    expectedFrontier: 0,
  });
  if (losingClaim.kind !== "Rejected") {
    throw new Error("portable fixture stale claim unexpectedly succeeded");
  }
  state = applied(state, {
    kind: "mark_dispatch_started",
    worldId: "branch-a",
    intentId,
  });
  state = applied(state, {
    kind: "record_effect_outcome",
    worldId: "branch-a",
    intentId,
    outcome: "Succeeded",
    detail: {
      adapter: "simulated-demo-adapter",
      receipt: "demo-receipt-001",
    },
  });
  const explanation = explainIntent(state, "branch-a", intentId);
  const finalBranchA = state.worlds["branch-a"];
  const finalBranchB = state.worlds["branch-b"];
  if (!finalBranchA || !finalBranchB || !explanation.claim || !explanation.outcome) {
    throw new Error("portable fixture final state is incomplete");
  }

  let fuelState = emptySystemState();
  fuelState = applied(fuelState, {
    kind: "create_world",
    worldId: "fuel-world",
    externalDomainId: "demo-reality",
  });
  fuelState = applied(fuelState, {
    kind: "create_actor",
    worldId: "fuel-world",
    actorId: "burner",
    definition: {
      ...actorDefinition,
      codeHash: "fuel-probe-v1",
    },
    initialState: { counter: 7 },
    effectDomainId: "demo-reality",
    sendTargets: [],
  });
  fuelState = applied(fuelState, {
    kind: "append_observation",
    observationId: "fuel-001",
    source: "m1-fuel-probe",
    payload: { kind: "burn", cost: 11 },
  });
  fuelState = applied(fuelState, {
    kind: "deliver_observation",
    worldId: "fuel-world",
    observationId: "fuel-001",
    actorId: "burner",
  });
  fuelState = applied(fuelState, {
    kind: "step_actor",
    worldId: "fuel-world",
    actorId: "burner",
  });
  const fuelWorld = fuelState.worlds["fuel-world"];
  const fuelActor = fuelWorld?.actors["burner"];
  const fuelLetter = fuelActor?.deadLetters[0];
  if (!fuelWorld || !fuelActor || !fuelLetter) {
    throw new Error("portable fuel fixture is incomplete");
  }

  return {
    schemaVersion: 1,
    inputs: {
      domainId: "demo-reality",
      originalWorldId: "original",
      branchAId: "branch-a",
      branchBId: "branch-b",
      actorId: "notifier",
      actorCodeHash: "demo-notifier-v1",
      runtimeAbiVersion: "world-abi-v0",
      observationId: "request-001",
      observationSource: "demo-button",
      initialState: { handled: 0 },
      message: {
        kind: "emit",
        payload: {
          action: "light-demo-beacon",
          message: "The selected world reached the outside boundary.",
        },
      },
    },
    derived: {
      capabilityId,
      envelopeId,
      intentId,
      claimId: explanation.claim.id,
      outcomeEvidenceId: explanation.outcome.evidenceId,
      turnHistoryId: explanation.turnHistoryId,
    },
    afterStep: {
      ...afterStep,
      equivalentExecution:
        afterStep.branchAExecutionHash === afterStep.branchBExecutionHash,
      branchALogicalTime: branchAAfterStep.logicalTime,
      branchBLogicalTime: branchBAfterStep.logicalTime,
    },
    final: {
      losingClaimError: losingClaim.reason,
      frontier: state.externalDomains["demo-reality"]?.currentFrontier,
      claimCount: Object.keys(state.claims).length,
      outcome: explanation.outcome.kind,
      observationId: explanation.observationId,
      observationSource: explanation.observationSource,
      branchAExecutionHash: executionStateHash(finalBranchA),
      branchBExecutionHash: executionStateHash(finalBranchB),
      branchAHeadHash: worldHeadHash(state, "branch-a"),
      branchBHeadHash: worldHeadHash(state, "branch-b"),
    },
    fuelProbe: {
      actorStatus: fuelActor.status,
      fault: fuelLetter.fault,
      logicalTime: fuelWorld.logicalTime,
      inboxLength: fuelActor.inbox.length,
      deadLetterCount: fuelActor.deadLetters.length,
      intentCount: Object.keys(fuelWorld.intents).length,
      stateContent: fuelActor.state.content,
      executionHash: executionStateHash(fuelWorld),
      worldHeadHash: worldHeadHash(fuelState, "fuel-world"),
    },
    coverage: {
      comparedTransitions: [
        "create_world portable projection",
        "create_actor effect capability bootstrap",
        "append_observation and deliver_observation",
        "fork_world actor and capability isolation",
        "step_actor committed effect intent",
        "step_actor trusted OutOfFuel fault",
        "claim_effect winner and stale rejection",
        "mark_dispatch_started",
        "record_effect_outcome",
      ],
      comparedDerivations: [
        "capability identifier",
        "external delivery identifier",
        "effect intent identifier",
        "claim identifier",
        "outcome evidence identifier",
        "turn history identifier",
        "execution state hashes",
        "world head hashes",
      ],
      outsideM1PortableScope: [
        "actor-to-actor send",
        "supervisor notification",
        "operator-declared external evidence",
        "storage publication and recovery",
      ],
    },
  } as const;
}
