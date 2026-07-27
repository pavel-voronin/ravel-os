import { apply, type Applied } from "../model/apply.ts";
import {
  executionStateHash,
  worldHeadHash,
} from "../model/canonical-hash.ts";
import type { Command } from "../model/commands.ts";
import { explainIntent, type IntentExplanation } from "../model/explain.ts";
import {
  appendOwnArrayValue,
  ownArrayLength,
  ownArrayValue,
} from "../model/own-array.ts";
import {
  emptySystemState,
  type ActorDefinition,
  type JsonValue,
  type SystemState,
} from "../model/state.ts";

export interface DemoStep {
  readonly number: number;
  readonly title: string;
  readonly explanation: string;
  readonly facts: readonly string[];
}

export interface DemoReport {
  readonly title: string;
  readonly scopeNotice: string;
  readonly steps: readonly DemoStep[];
  readonly proof: {
    readonly equivalentBeforeMaterialization: boolean;
    readonly winningFrontier: number;
    readonly staleBranchRejection: string;
    readonly finalOutcome: string;
  };
  readonly explanation: IntentExplanation;
  readonly finalState: SystemState;
}

const actorDefinition: ActorDefinition = {
  kind: "counter-v1",
  codeHash: "demo-notifier-v1",
  runtimeAbiVersion: "world-abi-v0",
  supervisorId: null,
};

function mustApply(state: SystemState, command: Command): Applied {
  const result = apply(state, command);
  if (result.kind === "Rejected") {
    throw new Error(`${command.kind} unexpectedly rejected: ${result.reason}`);
  }
  return result;
}

function fact(label: string, value: unknown): string {
  return `${label}: ${JSON.stringify(value)}`;
}

export function runDemoScenario(): DemoReport {
  let state = emptySystemState();
  const steps: DemoStep[] = [];

  state = mustApply(state, {
    kind: "create_world",
    worldId: "original",
    externalDomainId: "demo-reality",
  }).state;
  state = mustApply(state, {
    kind: "create_actor",
    worldId: "original",
    actorId: "notifier",
    definition: actorDefinition,
    initialState: { handled: 0 },
    effectDomainId: "demo-reality",
    sendTargets: [],
  }).state;
  state = mustApply(state, {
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
  }).state;
  state = mustApply(state, {
    kind: "deliver_observation",
    worldId: "original",
    observationId: "request-001",
    actorId: "notifier",
  }).state;
  appendOwnArrayValue(steps, {
    number: 1,
    title: "One reversible world receives a request",
    explanation:
      "The request is evidence from outside, but delivering it does not yet perform an outside action.",
    facts: [
      "External frontier is still 0",
      "The notifier has one message waiting",
      "No effect intent exists yet",
    ],
  });

  state = mustApply(state, {
    kind: "fork_world",
    sourceWorldId: "original",
    childWorldId: "branch-a",
  }).state;
  state = mustApply(state, {
    kind: "fork_world",
    sourceWorldId: "original",
    childWorldId: "branch-b",
  }).state;
  state = mustApply(state, {
    kind: "step_actor",
    worldId: "branch-a",
    actorId: "notifier",
  }).state;
  state = mustApply(state, {
    kind: "step_actor",
    worldId: "branch-b",
    actorId: "notifier",
  }).state;

  const branchA = state.worlds["branch-a"];
  const branchB = state.worlds["branch-b"];
  if (!branchA || !branchB) throw new Error("Demo branches are missing");
  const executionHashA = executionStateHash(branchA);
  const executionHashB = executionStateHash(branchB);
  const intentIds = Object.keys(branchA.intents);
  const intentId =
    ownArrayLength(intentIds) === 0
      ? undefined
      : ownArrayValue(intentIds, 0);
  if (!intentId || !branchB.intents[intentId]) {
    throw new Error("Equivalent demo intents were not created");
  }
  const equivalentBeforeMaterialization = executionHashA === executionHashB;
  appendOwnArrayValue(steps, {
    number: 2,
    title: "The world is forked and both branches compute independently",
    explanation:
      "Both branches handle the same message and arrive at the same computational state. Their histories remain distinct.",
    facts: [
      `Equivalent computation: ${equivalentBeforeMaterialization ? "YES" : "NO"}`,
      `Shared semantic intent id: ${intentId}`,
      `Branch A head: ${worldHeadHash(state, "branch-a").slice(0, 16)}…`,
      `Branch B head: ${worldHeadHash(state, "branch-b").slice(0, 16)}…`,
    ],
  });

  state = mustApply(state, {
    kind: "claim_effect",
    worldId: "branch-a",
    intentId,
    expectedFrontier: 0,
  }).state;
  const staleAttempt = apply(state, {
    kind: "claim_effect",
    worldId: "branch-b",
    intentId,
    expectedFrontier: 0,
  });
  if (staleAttempt.kind !== "Rejected") {
    throw new Error("The stale branch unexpectedly claimed the frontier");
  }
  appendOwnArrayValue(steps, {
    number: 3,
    title: "Only one branch can extend the external commitment line",
    explanation:
      "Branch A atomically reserves position 1. Branch B still expects position 0, so the model rejects it instead of duplicating the action.",
    facts: [
      "Branch A claim: ACCEPTED",
      `Branch B claim: REJECTED (${staleAttempt.reason})`,
      "External frontier advanced from 0 to 1",
    ],
  });

  state = mustApply(state, {
    kind: "mark_dispatch_started",
    worldId: "branch-a",
    intentId,
  }).state;
  state = mustApply(state, {
    kind: "record_effect_outcome",
    worldId: "branch-a",
    intentId,
    outcome: "Succeeded",
    detail: {
      adapter: "simulated-demo-adapter",
      receipt: "demo-receipt-001",
    },
  }).state;
  appendOwnArrayValue(steps, {
    number: 4,
    title: "The winning intent crosses the boundary in a controlled order",
    explanation:
      "DispatchStarted is recorded before the simulated adapter result. A real adapter is intentionally outside M0.",
    facts: [
      "Durable dispatch marker: RECORDED",
      "Simulated external outcome: SUCCEEDED",
      "Receipt: demo-receipt-001",
    ],
  });

  const explanation = explainIntent(state, "branch-a", intentId);
  appendOwnArrayValue(steps, {
    number: 5,
    title: "The system can explain why the effect exists",
    explanation:
      "The explanation follows the result back through the claim, capability, actor turn, input message, and original observation.",
    facts: [
      fact("Actor", explanation.actorId),
      fact("Observation", explanation.observationId),
      fact("Observation source", explanation.observationSource),
      fact(
        "Capability rights",
        ownArrayLength(explanation.capabilities) === 0
          ? []
          : ownArrayValue(explanation.capabilities, 0).rights,
      ),
      fact("Claim position", explanation.claim?.position ?? null),
      fact("Recorded outcome", explanation.outcome?.kind ?? null),
    ],
  });

  return {
    title: "Milestone M0 — one world forks, but reality does not",
    scopeNotice:
      "This is the executable reference model. The receipt is simulated; no real device or network is used yet.",
    steps,
    proof: {
      equivalentBeforeMaterialization,
      winningFrontier:
        state.externalDomains["demo-reality"]?.currentFrontier ?? -1,
      staleBranchRejection: staleAttempt.reason,
      finalOutcome: explanation.outcome?.kind ?? "Missing",
    },
    explanation,
    finalState: state,
  };
}
