import { canonicalize } from "../model/canonical-hash.ts";
import {
  appendOwnArrayValue,
  ownArrayLength,
  ownArrayValue,
} from "../model/own-array.ts";
import {
  ownRecordValue,
  setOwnRecordValue,
} from "../model/runtime-schema.ts";
import type { SystemState } from "../model/state.ts";
import { recover } from "./recovery.ts";
import { crashStorage, executeStorageStep } from "./storage-machine.ts";
import {
  buildTransitionPlan,
  initializeStorage,
  type TransitionPlan,
} from "./transition-plan.ts";

export interface CrashCase {
  readonly crashAfterSteps: number;
  readonly recovered: SystemState;
  readonly outcome: "Before" | "After";
}

export function exploreTransitionCrashes(
  before: SystemState,
  after: SystemState,
): readonly CrashCase[] {
  const initial = initializeStorage(before);
  const plan = buildTransitionPlan(initial, before, after);
  return explorePlanCrashes(initial, plan);
}

export function explorePlanCrashes(
  initial: ReturnType<typeof initializeStorage>,
  plan: TransitionPlan,
): readonly CrashCase[] {
  const before = canonicalize(plan.before);
  const after = canonicalize(plan.after);
  const cases: CrashCase[] = [];

  for (
    let crashAfterSteps = 0;
    crashAfterSteps <= ownArrayLength(plan.steps);
    crashAfterSteps += 1
  ) {
    let storage = structuredClone(initial);
    for (let stepIndex = 0; stepIndex < crashAfterSteps; stepIndex += 1) {
      storage = executeStorageStep(
        storage,
        ownArrayValue(plan.steps, stepIndex),
      );
    }
    const recovered = recover(crashStorage(storage));
    const serialized = canonicalize(recovered);
    if (serialized !== before && serialized !== after) {
      throw new Error(
        `Refinement violation after ${crashAfterSteps} storage steps`,
      );
    }
    appendOwnArrayValue(cases, {
      crashAfterSteps,
      recovered,
      outcome: serialized === before ? "Before" : "After",
    });
  }
  return cases;
}

export function constructNaiveSplitClaimState(
  before: SystemState,
  after: SystemState,
  worldId: string,
  domainId: string,
): SystemState {
  const hybrid = structuredClone(before);
  const afterDomain = ownRecordValue(after.externalDomains, domainId);
  if (!afterDomain) throw new Error(`Missing after-domain ${domainId}`);
  setOwnRecordValue(
    hybrid.externalDomains,
    domainId,
    structuredClone(afterDomain),
  );
  // The world, intent, and claims intentionally remain from `before`.
  if (!ownRecordValue(hybrid.worlds, worldId)) {
    throw new Error(`Missing before-world ${worldId}`);
  }
  return hybrid;
}
