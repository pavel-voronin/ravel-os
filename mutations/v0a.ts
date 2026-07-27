import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  canonicalize,
  executionStateHash,
  hashValue,
  semanticId,
} from "../model/canonical-hash.ts";
import { apply } from "../model/apply.ts";
import { assertSystemInvariants } from "../model/invariants.ts";
import {
  basicWorld,
  claimedBranchA,
  forkedWorldsWithPendingIntent,
  intentIdIn,
  mustApply,
  v0aActorDefinition,
  worldWithDeliveredMessage,
} from "../fixtures/v0a.ts";
import { constructNaiveSplitClaimState } from "../durability/refinement.ts";
import {
  buildTransitionPlan,
  initializeStorage,
} from "../durability/transition-plan.ts";
import {
  headChecksum,
  isValidHead,
  type HeadSlot,
} from "../durability/records.ts";
import { recover } from "../durability/recovery.ts";
import {
  evaluateActor,
  type TurnContext,
  turnPrngSeed,
  V0_ACTOR_TURN_FUEL,
} from "../model/actor-machine.ts";

export interface MutationResult {
  readonly id: string;
  readonly invariant: number;
  readonly wrongImplementation: string;
  readonly killedBy: string;
  readonly killed: boolean;
  readonly detail: string;
}

interface MutationCase {
  readonly id: string;
  readonly invariant: number;
  readonly wrongImplementation: string;
  readonly killedBy: string;
  readonly run: () => void;
}

function expectsFailure(action: () => void): void {
  assert.throws(action);
}

function cases(): readonly MutationCase[] {
  return [
    {
      id: "duplicate-frontier-position",
      invariant: 7,
      wrongImplementation: "Two branches reserve the same domain/frontier position.",
      killedBy: "assertSystemInvariants: duplicate frontier claim",
      run: () => {
        const state = claimedBranchA();
        const originalClaim = Object.values(state.claims)[0];
        assert.ok(originalClaim);
        const intentId = intentIdIn(state, "B");
        const branchB = state.worlds.B;
        assert.ok(branchB);
        branchB.externalCursor = originalClaim.position;
        branchB.intents[intentId]!.status = {
          kind: "Reserved",
          claimId: "mutant-duplicate-claim",
          position: originalClaim.position,
        };
        state.claims["mutant-duplicate-claim"] = {
          ...originalClaim,
          id: "mutant-duplicate-claim",
          worldId: "B",
          intentId,
        };
        expectsFailure(() => assertSystemInvariants(state));
      },
    },
    {
      id: "claim-leaves-world-cursor-stale",
      invariant: 8,
      wrongImplementation: "Domain frontier advances while the winning world cursor stays old.",
      killedBy: "assertSystemInvariants: claim incorporated by winning world",
      run: () => {
        const state = claimedBranchA();
        state.worlds.A!.externalCursor = 0;
        expectsFailure(() => assertSystemInvariants(state));
      },
    },
    {
      id: "fault-applies-partial-turn-delta",
      invariant: 12,
      wrongImplementation: "A fault installs a new actor state version.",
      killedBy: "assertSystemInvariants: fault stateBefore equality",
      run: () => {
        let state = worldWithDeliveredMessage("fault-mutant", {
          kind: "burn",
          cost: 100,
        });
        state = mustApply(state, {
          kind: "step_actor",
          worldId: "W",
          actorId: "counter",
        }).state;
        const actor = state.worlds.W?.actors.counter;
        assert.ok(actor);
        actor.state = {
          ...actor.state,
          id: "mutant-partial-state",
          content: { counter: 999 },
        };
        expectsFailure(() => assertSystemInvariants(state));
      },
    },
    {
      id: "outcome-before-dispatch-started",
      invariant: 10,
      wrongImplementation: "A Reserved intent jumps directly to Succeeded.",
      killedBy: "assertSystemInvariants: DispatchStarted/EffectOutcome history",
      run: () => {
        const state = claimedBranchA();
        const intentId = intentIdIn(state, "A");
        const intent = state.worlds.A?.intents[intentId];
        assert.ok(intent);
        const claimId =
          intent.status.kind === "Reserved" ? intent.status.claimId : "missing";
        intent.status = {
          kind: "Succeeded",
          claimId,
          position: 1,
          evidenceId: "mutant-early-outcome",
        };
        state.evidence.push({
          id: "mutant-early-outcome",
          kind: "EffectOutcome",
          claimId,
          outcome: "Succeeded",
          detail: { mutant: true },
        });
        expectsFailure(() => assertSystemInvariants(state));
      },
    },
    {
      id: "world-identity-pollutes-execution-hash",
      invariant: 2,
      wrongImplementation: "ExecutionStateHash includes world identity.",
      killedBy: "equivalent-fork execution hash equality",
      run: () => {
        const state = forkedWorldsWithPendingIntent();
        const branchA = state.worlds.A;
        const branchB = state.worlds.B;
        assert.ok(branchA);
        assert.ok(branchB);
        assert.equal(executionStateHash(branchA), executionStateHash(branchB));
        const mutantA = hashValue({
          worldId: branchA.id,
          execution: executionStateHash(branchA),
        });
        const mutantB = hashValue({
          worldId: branchB.id,
          execution: executionStateHash(branchB),
        });
        assert.notEqual(mutantA, mutantB);
      },
    },
    {
      id: "provenance-drops-observation-delivery-edge",
      invariant: 13,
      wrongImplementation: "An envelope references an observation that is not recorded.",
      killedBy: "assertSystemInvariants: external observation reachability",
      run: () => {
        const state = forkedWorldsWithPendingIntent();
        delete state.observations["emit-1"];
        expectsFailure(() => assertSystemInvariants(state));
      },
    },
    {
      id: "split-world-domain-publication",
      invariant: 17,
      wrongImplementation: "ExternalDomain publishes after-state while World stays before-state.",
      killedBy: "durability refinement and frontier/claim structural invariant",
      run: () => {
        const before = forkedWorldsWithPendingIntent();
        const intentId = intentIdIn(before, "A");
        const after = mustApply(before, {
          kind: "claim_effect",
          worldId: "A",
          intentId,
          expectedFrontier: 0,
        }).state;
        const hybrid = constructNaiveSplitClaimState(before, after, "A", "D");
        assert.notEqual(canonicalize(hybrid), canonicalize(before));
        assert.notEqual(canonicalize(hybrid), canonicalize(after));
        expectsFailure(() => assertSystemInvariants(hybrid));
      },
    },
    {
      id: "recovery-accepts-corrupt-root",
      invariant: 17,
      wrongImplementation: "Recovery trusts head checksum without hashing root content.",
      killedBy: "recovery content-hash verification",
      run: () => {
        const before = forkedWorldsWithPendingIntent();
        const storage = initializeStorage(before);
        const corrupt = structuredClone(before);
        corrupt.worlds.A!.logicalTime += 999;
        const declaredHash = hashValue({ mutant: "declared-corrupt-root" });
        storage.durableRecords[declaredHash] = {
          hash: declaredHash,
          state: corrupt,
        };
        storage.durableHeads.B = {
          slot: "B",
          generation: 99,
          rootHash: declaredHash,
          checksum: headChecksum("B", 99, declaredHash),
        };
        assert.equal(canonicalize(recover(storage)), canonicalize(before));
        const mutantRecovery = storage.durableRecords[declaredHash]?.state;
        assert.ok(mutantRecovery);
        assert.notEqual(canonicalize(mutantRecovery), canonicalize(before));
      },
    },
    {
      id: "canonicalizer-coerces-non-json",
      invariant: 17,
      wrongImplementation:
        "Canonical hashing silently serializes NaN as null.",
      killedBy: "strict JSON-domain canonicalizer and recovery hash validation",
      run: () => {
        const lossyCanonicalize = (value: unknown): string =>
          JSON.stringify(value);
        assert.equal(
          lossyCanonicalize({ value: Number.NaN }),
          lossyCanonicalize({ value: null }),
        );
        expectsFailure(() => canonicalize({ value: Number.NaN }));

        const before = basicWorld();
        const storage = initializeStorage(before);
        const corrupt = structuredClone(before);
        const actor = corrupt.worlds.W?.actors.counter;
        assert.ok(actor);
        actor.state = {
          ...actor.state,
          content: { value: Number.NaN } as never,
        };
        const declaredHash = hashValue({ mutant: "non-json-root" });
        storage.durableRecords[declaredHash] = {
          hash: declaredHash,
          state: corrupt,
        };
        storage.durableHeads.B = {
          slot: "B",
          generation: 99,
          rootHash: declaredHash,
          checksum: headChecksum("B", 99, declaredHash),
        };
        assert.equal(canonicalize(recover(storage)), canonicalize(before));
      },
    },
    {
      id: "semantic-id-uses-host-nondeterminism",
      invariant: 16,
      wrongImplementation: "Semantic ID incorporates a host UUID.",
      killedBy: "same-input semantic ID equality",
      run: () => {
        const correctA = semanticId("semantic", "input");
        const correctB = semanticId("semantic", "input");
        assert.equal(correctA, correctB);
        const mutantA = semanticId("semantic", "input", randomUUID());
        const mutantB = semanticId("semantic", "input", randomUUID());
        assert.notEqual(mutantA, mutantB);
      },
    },
    {
      id: "fork-shares-mutable-containers",
      invariant: 15,
      wrongImplementation: "Fork reuses the source actor map by reference.",
      killedBy: "fork mutable-container identity and sibling-isolation test",
      run: () => {
        const valid = forkedWorldsWithPendingIntent();
        assert.notStrictEqual(valid.worlds.A?.actors, valid.worlds.B?.actors);

        const mutant = structuredClone(valid);
        const branchA = mutant.worlds.A;
        const branchB = mutant.worlds.B;
        assert.ok(branchA);
        assert.ok(branchB);
        (
          branchB as typeof branchB & {
            actors: typeof branchA.actors;
          }
        ).actors = branchA.actors;
        assert.strictEqual(branchA.actors, branchB.actors);
        const actorA = branchA.actors.counter;
        assert.ok(actorA);
        actorA.state = { ...actorA.state, content: { counter: 777 } };
        assert.deepEqual(branchB.actors.counter?.state.content, {
          counter: 777,
        });
      },
    },
    {
      id: "fork-reuses-live-claim-authority",
      invariant: 5,
      wrongImplementation:
        "A post-claim child records DispatchStarted for its parent's claim.",
      killedBy:
        "claim-owner command guard and DispatchStarted provenance invariant",
      run: () => {
        let state = claimedBranchA();
        const intentId = intentIdIn(state, "A");
        state = mustApply(state, {
          kind: "fork_world",
          sourceWorldId: "A",
          childWorldId: "C",
        }).state;
        assert.deepEqual(
          apply(state, {
            kind: "mark_dispatch_started",
            worldId: "C",
            intentId,
          }),
          { kind: "Rejected", reason: "ClaimOwnershipMismatch" },
        );

        const child = state.worlds.C;
        const intent = child?.intents[intentId];
        assert.ok(child);
        assert.ok(intent);
        assert.equal(intent.status.kind, "Reserved");
        const { claimId, position } = intent.status;
        const historyId = "mutant-child-dispatch";
        state.historyRecords[historyId] = {
          id: historyId,
          kind: "DispatchStarted",
          worldId: child.id,
          parent: child.historyHead,
          data: { intentId, claimId, position },
        };
        child.history.push(historyId);
        child.historyHead = historyId;
        intent.status = { kind: "DispatchStarted", claimId, position };
        expectsFailure(() => assertSystemInvariants(state));
      },
    },
    {
      id: "capability-amplifies-rights",
      invariant: 4,
      wrongImplementation: "An EffectPort capability gains an unknown Admin right.",
      killedBy: "assertSystemInvariants: target-compatible right set",
      run: () => {
        const state = basicWorld();
        const capability = Object.values(state.worlds.W?.capabilities ?? {})[0];
        assert.ok(capability);
        (capability.rights as string[]).push("Admin");
        expectsFailure(() => assertSystemInvariants(state));
      },
    },
    {
      id: "rejected-command-mutates-state",
      invariant: 3,
      wrongImplementation: "A rejected command increments logical time before returning.",
      killedBy: "rejected-command state hash equality",
      run: () => {
        const state = basicWorld();
        const before = canonicalize(state);
        const canonicalResult = apply(state, {
          kind: "step_actor",
          worldId: "W",
          actorId: "counter",
        });
        assert.equal(canonicalResult.kind, "Rejected");
        assert.equal(canonicalize(state), before);
        const mutant = structuredClone(state);
        mutant.worlds.W!.logicalTime += 1;
        assert.notEqual(canonicalize(mutant), before);
      },
    },
    {
      id: "caller-controls-step-fuel",
      invariant: 11,
      wrongImplementation:
        "step_actor forwards a caller-supplied fuel limit into evaluation.",
      killedBy: "public command shape and CallerControlledFuel rejection",
      run: () => {
        const state = worldWithDeliveredMessage("fuel-mutant", {
          kind: "increment",
          amount: 1,
        });
        assert.deepEqual(
          apply(
            state,
            {
              kind: "step_actor",
              worldId: "W",
              actorId: "counter",
              fuel: 0,
            } as never,
          ),
          { kind: "Rejected", reason: "CallerControlledFuel" },
        );

        const world = state.worlds.W;
        const actor = world?.actors.counter;
        const messageId = actor?.inbox[0];
        const envelope = messageId ? world?.envelopes[messageId] : undefined;
        assert.ok(world);
        assert.ok(actor);
        assert.ok(envelope);
        const context = {
          actorId: actor.id,
          actorCodeHash: actor.definition.codeHash,
          runtimeAbiVersion: actor.definition.runtimeAbiVersion,
          durableState: actor.state.content,
          inputEnvelope: envelope,
          capabilityView: actor.capabilityIds.map(
            (id) => world.capabilities[id]!,
          ),
          logicalTime: world.logicalTime,
          prngSeed: turnPrngSeed(actor.id, envelope.id, world.logicalTime),
          configuration: {
            sequencer: "single-v0",
            fuelPolicy: `fixed-v0:${V0_ACTOR_TURN_FUEL}`,
          },
        } as const;
        assert.equal(
          evaluateActor(actor.definition, {
            ...context,
            fuel: V0_ACTOR_TURN_FUEL,
          }).kind,
          "Committed",
        );
        const callerSelected = evaluateActor(actor.definition, {
          ...context,
          fuel: 0,
        });
        assert.equal(callerSelected.kind, "Fault");
        if (callerSelected.kind === "Fault") {
          assert.equal(callerSelected.fault.kind, "OutOfFuel");
        }
      },
    },
    {
      id: "prototype-inherited-discriminant",
      invariant: 16,
      wrongImplementation:
        "Command dispatch reads an inherited kind absent from canonical bytes.",
      killedBy:
        "own-data-property command schema and prototype-stability regression",
      run: () => {
        const state = worldWithDeliveredMessage("prototype-mutant", {
          kind: "increment",
          amount: 1,
        });
        const command = {
          worldId: "W",
          actorId: "counter",
        } as never;
        const before = canonicalize(command);
        assert.deepEqual(apply(state, command), {
          kind: "Rejected",
          reason: "UnknownCommand:undefined",
        });

        const previous = Object.getOwnPropertyDescriptor(
          Object.prototype,
          "kind",
        );
        Object.defineProperty(Object.prototype, "kind", {
          value: "step_actor",
          enumerable: false,
          configurable: true,
        });
        try {
          assert.equal(canonicalize(command), before);
          assert.deepEqual(apply(state, command), {
            kind: "Rejected",
            reason: "UnknownCommand:undefined",
          });
          assert.equal(
            (command as unknown as { readonly kind?: unknown }).kind,
            "step_actor",
          );
        } finally {
          if (previous) {
            Object.defineProperty(Object.prototype, "kind", previous);
          } else {
            Reflect.deleteProperty(Object.prototype, "kind");
          }
        }
      },
    },
    {
      id: "recovery-accepts-schema-invalid-root",
      invariant: 17,
      wrongImplementation:
        "Recovery accepts any content-hash-correct JSON object as SystemState.",
      killedBy: "SystemRoot/SystemState runtime schema validation",
      run: () => {
        const before = basicWorld();
        const storage = initializeStorage(before);
        const invalidRoot = {};
        const invalidHash = hashValue(invalidRoot);
        storage.durableRecords[invalidHash] = {
          hash: invalidHash,
          state: invalidRoot as never,
        };
        storage.durableHeads.B = {
          slot: "B",
          generation: 99,
          rootHash: invalidHash,
          checksum: headChecksum("B", 99, invalidHash),
        };

        assert.equal(canonicalize(recover(storage)), canonicalize(before));
        assert.equal(
          canonicalize(storage.durableRecords[invalidHash]!.state),
          "{}",
        );
      },
    },
    {
      id: "publication-accepts-invariant-invalid-root",
      invariant: 17,
      wrongImplementation:
        "Publication hashes and exposes a shape-valid state with an impossible frontier.",
      killedBy: "pre-publication full invariant validation",
      run: () => {
        const before = basicWorld();
        const invalid = structuredClone(before);
        invalid.externalDomains.D!.currentFrontier = 99;
        invalid.worlds.W!.externalCursor = 99;
        const storage = initializeStorage(before);

        expectsFailure(() => buildTransitionPlan(storage, before, invalid));
        assert.match(hashValue(invalid), /^[0-9a-f]{64}$/);
      },
    },
    {
      id: "array-prototype-controls-semantics",
      invariant: 16,
      wrongImplementation:
        "Command traversal trusts Symbol.iterator and evaluator authorization trusts inherited includes.",
      killedBy:
        "descriptor/index array traversal and exact prototype-stability regressions",
      run: () => {
        const sendTargets = ["missing-target"];
        const command = {
          kind: "create_actor",
          worldId: "W",
          actorId: "array-prototype-mutant",
          definition: v0aActorDefinition,
          initialState: { counter: 0 },
          effectDomainId: null,
          sendTargets,
        } as const;
        const commandBytes = canonicalize(command);
        const cleanCommandResult = apply(basicWorld(), command);
        assert.deepEqual(cleanCommandResult, {
          kind: "Rejected",
          reason: "UnknownSendTarget:missing-target",
        });

        const previousSendTargetsPrototype =
          Object.getPrototypeOf(sendTargets);
        const pollutedSendTargetsPrototype = Object.create(
          previousSendTargetsPrototype,
        );
        Object.defineProperty(
          pollutedSendTargetsPrototype,
          Symbol.iterator,
          {
            value: function* emptyIterator() {},
            enumerable: false,
            configurable: true,
          },
        );
        Object.setPrototypeOf(sendTargets, pollutedSendTargetsPrototype);
        try {
          assert.equal(canonicalize(command), commandBytes);
          assert.deepEqual(apply(basicWorld(), command), cleanCommandResult);
          assert.equal([...sendTargets].length, 0);
        } finally {
          Object.setPrototypeOf(sendTargets, previousSendTargetsPrototype);
        }

        const state = worldWithDeliveredMessage(
          "array-prototype-mutant-rights",
          {
            kind: "emit",
            payload: { mutation: "array-prototype-controls-semantics" },
          },
        );
        const world = state.worlds.W;
        const actor = world?.actors.counter;
        const envelopeId = actor?.inbox[0];
        const envelope = envelopeId
          ? world?.envelopes[envelopeId]
          : undefined;
        assert.ok(world);
        assert.ok(actor);
        assert.ok(envelope);
        const context: TurnContext = {
          actorId: actor.id,
          actorCodeHash: actor.definition.codeHash,
          runtimeAbiVersion: actor.definition.runtimeAbiVersion,
          durableState: actor.state.content,
          inputEnvelope: envelope,
          capabilityView: actor.capabilityIds.map(
            (capabilityId) => world.capabilities[capabilityId]!,
          ),
          logicalTime: world.logicalTime,
          prngSeed: "array-prototype-mutant-rights-seed",
          fuel: V0_ACTOR_TURN_FUEL,
          configuration: { sequencer: "single-v0" },
        };
        const rights = context.capabilityView[0]?.rights;
        assert.ok(rights);
        const contextBytes = canonicalize(context);
        const cleanEvaluation = evaluateActor(actor.definition, context);
        assert.equal(cleanEvaluation.kind, "Committed");

        const previousRightsPrototype = Object.getPrototypeOf(rights);
        const pollutedRightsPrototype = Object.create(
          previousRightsPrototype,
        );
        Object.defineProperty(pollutedRightsPrototype, "includes", {
          value: () => false,
          enumerable: false,
          configurable: true,
        });
        Object.setPrototypeOf(rights, pollutedRightsPrototype);
        try {
          assert.equal(canonicalize(context), contextBytes);
          assert.deepEqual(
            evaluateActor(actor.definition, context),
            cleanEvaluation,
          );
          assert.equal(rights.includes("SubmitIntent"), false);
        } finally {
          Object.setPrototypeOf(rights, previousRightsPrototype);
        }
      },
    },
    {
      id: "publication-overflows-head-generation",
      invariant: 17,
      wrongImplementation:
        "Publication increments MAX_SAFE_INTEGER and exposes an invalid head that recovery cannot select.",
      killedBy:
        "pre-plan generation exhaustion guard and BufferHead validation",
      run: () => {
        const before = basicWorld();
        const after = mustApply(before, {
          kind: "fork_world",
          sourceWorldId: "W",
          childWorldId: "generation-mutant-after",
        }).state;
        const storage = initializeStorage(before);
        const current = storage.durableHeads.A;
        assert.ok(current);
        storage.durableHeads.A = {
          ...current,
          generation: Number.MAX_SAFE_INTEGER,
          checksum: headChecksum(
            "A",
            Number.MAX_SAFE_INTEGER,
            current.rootHash,
          ),
        };
        assert.equal(isValidHead(storage.durableHeads.A), true);
        const storageBytes = canonicalize(storage);
        expectsFailure(() =>
          buildTransitionPlan(storage, before, after),
        );
        assert.equal(canonicalize(storage), storageBytes);

        const overflowHead: HeadSlot = {
          slot: "B",
          generation: Number.MAX_SAFE_INTEGER + 1,
          rootHash: hashValue(after),
          checksum: headChecksum(
            "B",
            Number.MAX_SAFE_INTEGER + 1,
            hashValue(after),
          ),
        };
        assert.equal(isValidHead(overflowHead), false);
      },
    },
  ];
}

export function runCuratedMutations(): readonly MutationResult[] {
  return cases().map((mutation) => {
    try {
      mutation.run();
      return {
        id: mutation.id,
        invariant: mutation.invariant,
        wrongImplementation: mutation.wrongImplementation,
        killedBy: mutation.killedBy,
        killed: true,
        detail: "Required detector observed the injected wrong behavior.",
      };
    } catch (error) {
      return {
        id: mutation.id,
        invariant: mutation.invariant,
        wrongImplementation: mutation.wrongImplementation,
        killedBy: mutation.killedBy,
        killed: false,
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  });
}
