import {
  canonicalize,
  InvalidJsonValue,
  isProxyObject,
} from "./canonical-hash.ts";
import type { Command } from "./commands.ts";
import {
  isArray,
  ownArrayEvery,
  ownArrayForEach,
  ownArrayIncludes,
  ownArrayJoin,
  ownArrayMap,
  ownArrayValue,
  sortOwnArray,
} from "./own-array.ts";
import type {
  ActorDefinition,
  SystemState,
} from "./state.ts";

type JsonObject = Record<string, unknown>;

const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
const defineProperty = Object.defineProperty;

export class SchemaViolation extends TypeError {
  constructor(path: string, reason: string) {
    super(`Invalid runtime schema at ${path}: ${reason}`);
    this.name = "SchemaViolation";
  }
}

export function ownDataProperty(value: unknown, key: string): unknown {
  if (
    value === null ||
    typeof value !== "object" ||
    isProxyObject(value)
  ) {
    return undefined;
  }
  const descriptor = getOwnPropertyDescriptor(value, key);
  return descriptor && descriptor.enumerable && "value" in descriptor
    ? descriptor.value
    : undefined;
}

export function hasOwnDataProperty(value: unknown, key: string): boolean {
  if (
    value === null ||
    typeof value !== "object" ||
    isProxyObject(value)
  ) {
    return false;
  }
  const descriptor = getOwnPropertyDescriptor(value, key);
  return Boolean(descriptor?.enumerable && "value" in descriptor);
}

export function ownRecordValue<T>(
  record: Readonly<Record<string, T>>,
  key: string,
): T | undefined {
  return hasOwnDataProperty(record, key)
    ? (ownDataProperty(record, key) as T)
    : undefined;
}

export function setOwnRecordValue<T>(
  record: Record<string, T>,
  key: string,
  value: T,
): void {
  defineProperty(record, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

function schema(
  condition: unknown,
  path: string,
  reason: string,
): asserts condition {
  if (!condition) throw new SchemaViolation(path, reason);
}

function assertCanonicalJson(value: unknown, path: string): void {
  try {
    canonicalize(value);
  } catch (error) {
    if (error instanceof InvalidJsonValue) {
      throw new SchemaViolation(path, error.message);
    }
    throw error;
  }
}

function objectValue(value: unknown, path: string): JsonObject {
  schema(
    value !== null && typeof value === "object" && !isArray(value),
    path,
    "expected object",
  );
  return value as JsonObject;
}

function member(object: JsonObject, key: string, path: string): unknown {
  const value = ownDataProperty(object, key);
  schema(
    hasOwnDataProperty(object, key),
    `${path}.${key}`,
    "missing own data property",
  );
  return value;
}

function exactKeys(
  object: JsonObject,
  expected: readonly string[],
  path: string,
): void {
  const actual = Object.keys(object);
  const wanted = ownArrayMap(expected, (key) => key);
  sortOwnArray(actual, (left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  sortOwnArray(wanted, (left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  schema(
    actual.length === wanted.length &&
      ownArrayEvery(
        actual,
        (key, index) => key === ownArrayValue(wanted, index),
      ),
    path,
    `expected keys [${ownArrayJoin(wanted, ", ")}], got [${ownArrayJoin(actual, ", ")}]`,
  );
}

function stringValue(value: unknown, path: string): string {
  schema(typeof value === "string", path, "expected string");
  return value;
}

function nullableString(value: unknown, path: string): string | null {
  schema(value === null || typeof value === "string", path, "expected string|null");
  return value;
}

function naturalNumber(value: unknown, path: string): number {
  schema(
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
    path,
    "expected non-negative safe integer",
  );
  return value;
}

function arrayValue(value: unknown, path: string): readonly unknown[] {
  schema(isArray(value), path, "expected array");
  return value;
}

function stringArray(value: unknown, path: string): readonly string[] {
  return ownArrayMap(arrayValue(value, path), (item, index) =>
    stringValue(item, `${path}[${index}]`),
  );
}

function distinctStringArray(
  value: unknown,
  path: string,
): readonly string[] {
  const items = stringArray(value, path);
  const seen = new Set<string>();
  ownArrayForEach(items, (item, index) => {
    schema(
      !seen.has(item),
      `${path}[${index}]`,
      `duplicate identifier ${item}`,
    );
    seen.add(item);
  });
  return items;
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  path: string,
): T {
  schema(
    typeof value === "string" && ownArrayIncludes(allowed, value as T),
    path,
    `expected one of ${ownArrayJoin(allowed, ", ")}`,
  );
  return value as T;
}

function recordValues(
  value: unknown,
  path: string,
  validate: (entry: unknown, entryPath: string, key: string) => void,
): void {
  const object = objectValue(value, path);
  ownArrayForEach(Object.entries(object), (pair) => {
    const key = ownArrayValue(pair, 0) as string;
    const entry = ownArrayValue(pair, 1);
    validate(entry, `${path}.${key}`, key);
  });
}

function assertActorDefinition(value: unknown, path: string): void {
  const object = objectValue(value, path);
  exactKeys(
    object,
    ["kind", "codeHash", "runtimeAbiVersion", "supervisorId"],
    path,
  );
  schema(
    member(object, "kind", path) === "counter-v1",
    `${path}.kind`,
    "expected counter-v1",
  );
  stringValue(member(object, "codeHash", path), `${path}.codeHash`);
  stringValue(
    member(object, "runtimeAbiVersion", path),
    `${path}.runtimeAbiVersion`,
  );
  nullableString(member(object, "supervisorId", path), `${path}.supervisorId`);
}

function assertFaultReason(value: unknown, path: string): void {
  const object = objectValue(value, path);
  const kind = stringValue(member(object, "kind", path), `${path}.kind`);
  if (kind === "OutOfFuel") {
    exactKeys(object, ["kind", "required", "available"], path);
    naturalNumber(member(object, "required", path), `${path}.required`);
    naturalNumber(member(object, "available", path), `${path}.available`);
    return;
  }
  schema(
    kind === "DeterministicFault" || kind === "InvalidCapabilityOperation",
    `${path}.kind`,
    "unknown fault kind",
  );
  exactKeys(object, ["kind", "message"], path);
  stringValue(member(object, "message", path), `${path}.message`);
}

function assertActorState(value: unknown, path: string): void {
  const object = objectValue(value, path);
  exactKeys(object, ["id", "content", "previous", "createdBy"], path);
  const id = stringValue(member(object, "id", path), `${path}.id`);
  const previous = nullableString(
    member(object, "previous", path),
    `${path}.previous`,
  );
  schema(
    previous !== id,
    `${path}.previous`,
    "state version cannot reference itself",
  );
  stringValue(member(object, "createdBy", path), `${path}.createdBy`);
}

function assertDeadLetter(value: unknown, path: string): void {
  const object = objectValue(value, path);
  exactKeys(object, ["envelopeId", "fault", "faultHistory"], path);
  stringValue(member(object, "envelopeId", path), `${path}.envelopeId`);
  assertFaultReason(member(object, "fault", path), `${path}.fault`);
  stringValue(member(object, "faultHistory", path), `${path}.faultHistory`);
}

function assertActor(value: unknown, path: string, key: string): void {
  const object = objectValue(value, path);
  exactKeys(
    object,
    [
      "id",
      "definition",
      "status",
      "state",
      "inbox",
      "deadLetters",
      "capabilityIds",
    ],
    path,
  );
  schema(
    stringValue(member(object, "id", path), `${path}.id`) === key,
    `${path}.id`,
    "map key does not match actor id",
  );
  assertActorDefinition(member(object, "definition", path), `${path}.definition`);
  oneOf(member(object, "status", path), ["Runnable", "Faulted"], `${path}.status`);
  assertActorState(member(object, "state", path), `${path}.state`);
  distinctStringArray(member(object, "inbox", path), `${path}.inbox`);
  ownArrayForEach(
    arrayValue(member(object, "deadLetters", path), `${path}.deadLetters`),
    (entry, index) => assertDeadLetter(entry, `${path}.deadLetters[${index}]`),
  );
  distinctStringArray(
    member(object, "capabilityIds", path),
    `${path}.capabilityIds`,
  );
}

function assertEnvelopeOrigin(value: unknown, path: string): void {
  const object = objectValue(value, path);
  const kind = stringValue(member(object, "kind", path), `${path}.kind`);
  if (kind === "ExternalObservation") {
    exactKeys(object, ["kind", "observationId", "deliveryHistory"], path);
    stringValue(member(object, "observationId", path), `${path}.observationId`);
    stringValue(
      member(object, "deliveryHistory", path),
      `${path}.deliveryHistory`,
    );
    return;
  }
  if (kind === "ActorTurn") {
    exactKeys(object, ["kind", "turnHistory", "senderActorId"], path);
    stringValue(member(object, "turnHistory", path), `${path}.turnHistory`);
    stringValue(member(object, "senderActorId", path), `${path}.senderActorId`);
    return;
  }
  schema(kind === "SystemFault", `${path}.kind`, "unknown envelope origin");
  exactKeys(object, ["kind", "faultHistory", "failedEnvelopeId"], path);
  stringValue(member(object, "faultHistory", path), `${path}.faultHistory`);
  stringValue(
    member(object, "failedEnvelopeId", path),
    `${path}.failedEnvelopeId`,
  );
}

function assertEnvelope(value: unknown, path: string, key: string): void {
  const object = objectValue(value, path);
  exactKeys(object, ["id", "targetActorId", "payload", "origin"], path);
  schema(
    stringValue(member(object, "id", path), `${path}.id`) === key,
    `${path}.id`,
    "map key does not match envelope id",
  );
  stringValue(member(object, "targetActorId", path), `${path}.targetActorId`);
  assertEnvelopeOrigin(member(object, "origin", path), `${path}.origin`);
}

function assertCapabilityTarget(value: unknown, path: string): void {
  const object = objectValue(value, path);
  const kind = stringValue(member(object, "kind", path), `${path}.kind`);
  if (kind === "EffectPort") {
    exactKeys(object, ["kind", "domainId"], path);
    stringValue(member(object, "domainId", path), `${path}.domainId`);
    return;
  }
  schema(kind === "ActorEndpoint", `${path}.kind`, "unknown capability target");
  exactKeys(object, ["kind", "actorId"], path);
  stringValue(member(object, "actorId", path), `${path}.actorId`);
}

function assertCapability(value: unknown, path: string, key: string): void {
  const object = objectValue(value, path);
  exactKeys(
    object,
    [
      "id",
      "worldDomain",
      "holderActorId",
      "target",
      "rights",
      "parentCapabilityId",
      "createdBy",
    ],
    path,
  );
  schema(
    stringValue(member(object, "id", path), `${path}.id`) === key,
    `${path}.id`,
    "map key does not match capability id",
  );
  stringValue(member(object, "worldDomain", path), `${path}.worldDomain`);
  stringValue(member(object, "holderActorId", path), `${path}.holderActorId`);
  assertCapabilityTarget(member(object, "target", path), `${path}.target`);
  ownArrayForEach(
    distinctStringArray(member(object, "rights", path), `${path}.rights`),
    (right, index) =>
      oneOf(right, ["SubmitIntent", "Send"], `${path}.rights[${index}]`),
  );
  nullableString(
    member(object, "parentCapabilityId", path),
    `${path}.parentCapabilityId`,
  );
  stringValue(member(object, "createdBy", path), `${path}.createdBy`);
}

function assertIntentStatus(value: unknown, path: string): void {
  const object = objectValue(value, path);
  const kind = stringValue(member(object, "kind", path), `${path}.kind`);
  if (kind === "Pending") {
    exactKeys(object, ["kind"], path);
    return;
  }
  if (
    kind === "Reserved" ||
    kind === "DispatchStarted" ||
    kind === "CanceledBeforeDispatch"
  ) {
    exactKeys(object, ["kind", "claimId", "position"], path);
    stringValue(member(object, "claimId", path), `${path}.claimId`);
    naturalNumber(member(object, "position", path), `${path}.position`);
    return;
  }
  oneOf(kind, ["Succeeded", "KnownFailure", "Ambiguous"], `${path}.kind`);
  exactKeys(object, ["kind", "claimId", "position", "evidenceId"], path);
  stringValue(member(object, "claimId", path), `${path}.claimId`);
  naturalNumber(member(object, "position", path), `${path}.position`);
  stringValue(member(object, "evidenceId", path), `${path}.evidenceId`);
}

function assertIntent(value: unknown, path: string, key: string): void {
  const object = objectValue(value, path);
  exactKeys(
    object,
    [
      "id",
      "creatorActorId",
      "creatorHistory",
      "domainId",
      "payload",
      "status",
    ],
    path,
  );
  schema(
    stringValue(member(object, "id", path), `${path}.id`) === key,
    `${path}.id`,
    "map key does not match intent id",
  );
  stringValue(
    member(object, "creatorActorId", path),
    `${path}.creatorActorId`,
  );
  stringValue(
    member(object, "creatorHistory", path),
    `${path}.creatorHistory`,
  );
  stringValue(member(object, "domainId", path), `${path}.domainId`);
  assertIntentStatus(member(object, "status", path), `${path}.status`);
}

function assertWorld(value: unknown, path: string, key: string): void {
  const object = objectValue(value, path);
  exactKeys(
    object,
    [
      "id",
      "parentWorldId",
      "forkedAt",
      "externalDomainId",
      "externalCursor",
      "logicalTime",
      "actors",
      "envelopes",
      "capabilities",
      "intents",
      "history",
      "historyHead",
    ],
    path,
  );
  schema(
    stringValue(member(object, "id", path), `${path}.id`) === key,
    `${path}.id`,
    "map key does not match world id",
  );
  nullableString(member(object, "parentWorldId", path), `${path}.parentWorldId`);
  nullableString(member(object, "forkedAt", path), `${path}.forkedAt`);
  stringValue(
    member(object, "externalDomainId", path),
    `${path}.externalDomainId`,
  );
  naturalNumber(
    member(object, "externalCursor", path),
    `${path}.externalCursor`,
  );
  naturalNumber(member(object, "logicalTime", path), `${path}.logicalTime`);
  recordValues(member(object, "actors", path), `${path}.actors`, assertActor);
  recordValues(
    member(object, "envelopes", path),
    `${path}.envelopes`,
    assertEnvelope,
  );
  recordValues(
    member(object, "capabilities", path),
    `${path}.capabilities`,
    assertCapability,
  );
  recordValues(member(object, "intents", path), `${path}.intents`, assertIntent);
  distinctStringArray(member(object, "history", path), `${path}.history`);
  stringValue(member(object, "historyHead", path), `${path}.historyHead`);
}

function assertExternalDomain(value: unknown, path: string, key: string): void {
  const object = objectValue(value, path);
  exactKeys(object, ["id", "currentFrontier"], path);
  schema(
    stringValue(member(object, "id", path), `${path}.id`) === key,
    `${path}.id`,
    "map key does not match domain id",
  );
  naturalNumber(
    member(object, "currentFrontier", path),
    `${path}.currentFrontier`,
  );
}

function assertObservation(value: unknown, path: string, key: string): void {
  const object = objectValue(value, path);
  exactKeys(object, ["id", "source", "payload", "evidenceId"], path);
  schema(
    stringValue(member(object, "id", path), `${path}.id`) === key,
    `${path}.id`,
    "map key does not match observation id",
  );
  stringValue(member(object, "source", path), `${path}.source`);
  stringValue(member(object, "evidenceId", path), `${path}.evidenceId`);
}

function assertClaim(value: unknown, path: string, key: string): void {
  const object = objectValue(value, path);
  exactKeys(
    object,
    ["id", "domainId", "position", "worldId", "intentId", "createdBy"],
    path,
  );
  schema(
    stringValue(member(object, "id", path), `${path}.id`) === key,
    `${path}.id`,
    "map key does not match claim id",
  );
  stringValue(member(object, "domainId", path), `${path}.domainId`);
  naturalNumber(member(object, "position", path), `${path}.position`);
  stringValue(member(object, "worldId", path), `${path}.worldId`);
  stringValue(member(object, "intentId", path), `${path}.intentId`);
  stringValue(member(object, "createdBy", path), `${path}.createdBy`);
}

function assertEvidence(value: unknown, path: string): void {
  const object = objectValue(value, path);
  const kind = stringValue(member(object, "kind", path), `${path}.kind`);
  if (kind === "Observation") {
    exactKeys(object, ["id", "kind", "observationId", "source"], path);
    stringValue(member(object, "id", path), `${path}.id`);
    stringValue(member(object, "observationId", path), `${path}.observationId`);
    stringValue(member(object, "source", path), `${path}.source`);
    return;
  }
  if (kind === "EffectOutcome") {
    exactKeys(object, ["id", "kind", "claimId", "outcome", "detail"], path);
    stringValue(member(object, "id", path), `${path}.id`);
    stringValue(member(object, "claimId", path), `${path}.claimId`);
    oneOf(
      member(object, "outcome", path),
      ["Succeeded", "KnownFailure", "Ambiguous"],
      `${path}.outcome`,
    );
    return;
  }
  schema(kind === "OperatorDeclaration", `${path}.kind`, "unknown evidence kind");
  exactKeys(object, ["id", "kind", "statement", "detail"], path);
  stringValue(member(object, "id", path), `${path}.id`);
  stringValue(member(object, "statement", path), `${path}.statement`);
}

function assertHistory(value: unknown, path: string, key: string): void {
  const object = objectValue(value, path);
  exactKeys(object, ["id", "kind", "worldId", "parent", "data"], path);
  schema(
    stringValue(member(object, "id", path), `${path}.id`) === key,
    `${path}.id`,
    "map key does not match history id",
  );
  oneOf(
    member(object, "kind", path),
    [
      "CreateWorld",
      "CreateActor",
      "DeliverObservation",
      "ActorTurnCommitted",
      "ActorTurnFaulted",
      "ForkWorld",
      "ClaimEffect",
      "DispatchStarted",
      "EffectOutcome",
    ],
    `${path}.kind`,
  );
  stringValue(member(object, "worldId", path), `${path}.worldId`);
  nullableString(member(object, "parent", path), `${path}.parent`);
}

export function assertSystemStateShape(
  value: unknown,
): asserts value is SystemState {
  assertCanonicalJson(value, "$");
  const object = objectValue(value, "$");
  exactKeys(
    object,
    [
      "worlds",
      "externalDomains",
      "observations",
      "claims",
      "evidence",
      "historyRecords",
    ],
    "$",
  );
  recordValues(member(object, "worlds", "$"), "$.worlds", assertWorld);
  recordValues(
    member(object, "externalDomains", "$"),
    "$.externalDomains",
    assertExternalDomain,
  );
  recordValues(
    member(object, "observations", "$"),
    "$.observations",
    assertObservation,
  );
  recordValues(member(object, "claims", "$"), "$.claims", assertClaim);
  ownArrayForEach(
    arrayValue(member(object, "evidence", "$"), "$.evidence"),
    (entry, index) => assertEvidence(entry, `$.evidence[${index}]`),
  );
  recordValues(
    member(object, "historyRecords", "$"),
    "$.historyRecords",
    assertHistory,
  );
}

const commandKinds = [
  "create_world",
  "create_actor",
  "append_observation",
  "deliver_observation",
  "step_actor",
  "fork_world",
  "claim_effect",
  "mark_dispatch_started",
  "record_effect_outcome",
  "declare_external_evidence",
] as const;

export function ownCommandKind(value: unknown): string | undefined {
  const kind = ownDataProperty(value, "kind");
  return typeof kind === "string" ? kind : undefined;
}

export function isKnownCommandKind(
  value: string,
): value is Command["kind"] {
  return ownArrayIncludes(commandKinds, value as Command["kind"]);
}

export function assertCommandShape(value: unknown): asserts value is Command {
  assertCanonicalJson(value, "$command");
  const object = objectValue(value, "$command");
  const kind = oneOf(
    member(object, "kind", "$command"),
    commandKinds,
    "$command.kind",
  );
  switch (kind) {
    case "create_world":
      exactKeys(object, ["kind", "worldId", "externalDomainId"], "$command");
      stringValue(member(object, "worldId", "$command"), "$command.worldId");
      stringValue(
        member(object, "externalDomainId", "$command"),
        "$command.externalDomainId",
      );
      return;
    case "create_actor":
      exactKeys(
        object,
        [
          "kind",
          "worldId",
          "actorId",
          "definition",
          "initialState",
          "effectDomainId",
          "sendTargets",
        ],
        "$command",
      );
      stringValue(member(object, "worldId", "$command"), "$command.worldId");
      stringValue(member(object, "actorId", "$command"), "$command.actorId");
      assertActorDefinition(
        member(object, "definition", "$command"),
        "$command.definition",
      );
      nullableString(
        member(object, "effectDomainId", "$command"),
        "$command.effectDomainId",
      );
      distinctStringArray(
        member(object, "sendTargets", "$command"),
        "$command.sendTargets",
      );
      return;
    case "append_observation":
      exactKeys(
        object,
        ["kind", "observationId", "source", "payload"],
        "$command",
      );
      stringValue(
        member(object, "observationId", "$command"),
        "$command.observationId",
      );
      stringValue(member(object, "source", "$command"), "$command.source");
      return;
    case "deliver_observation":
      exactKeys(
        object,
        ["kind", "worldId", "observationId", "actorId"],
        "$command",
      );
      stringValue(member(object, "worldId", "$command"), "$command.worldId");
      stringValue(
        member(object, "observationId", "$command"),
        "$command.observationId",
      );
      stringValue(member(object, "actorId", "$command"), "$command.actorId");
      return;
    case "step_actor":
      exactKeys(object, ["kind", "worldId", "actorId"], "$command");
      stringValue(member(object, "worldId", "$command"), "$command.worldId");
      stringValue(member(object, "actorId", "$command"), "$command.actorId");
      return;
    case "fork_world":
      exactKeys(
        object,
        ["kind", "sourceWorldId", "childWorldId"],
        "$command",
      );
      stringValue(
        member(object, "sourceWorldId", "$command"),
        "$command.sourceWorldId",
      );
      stringValue(
        member(object, "childWorldId", "$command"),
        "$command.childWorldId",
      );
      return;
    case "claim_effect":
      exactKeys(
        object,
        ["kind", "worldId", "intentId", "expectedFrontier"],
        "$command",
      );
      stringValue(member(object, "worldId", "$command"), "$command.worldId");
      stringValue(member(object, "intentId", "$command"), "$command.intentId");
      naturalNumber(
        member(object, "expectedFrontier", "$command"),
        "$command.expectedFrontier",
      );
      return;
    case "mark_dispatch_started":
      exactKeys(object, ["kind", "worldId", "intentId"], "$command");
      stringValue(member(object, "worldId", "$command"), "$command.worldId");
      stringValue(member(object, "intentId", "$command"), "$command.intentId");
      return;
    case "record_effect_outcome":
      exactKeys(
        object,
        ["kind", "worldId", "intentId", "outcome", "detail"],
        "$command",
      );
      stringValue(member(object, "worldId", "$command"), "$command.worldId");
      stringValue(member(object, "intentId", "$command"), "$command.intentId");
      oneOf(
        member(object, "outcome", "$command"),
        ["Succeeded", "KnownFailure", "Ambiguous"],
        "$command.outcome",
      );
      return;
    case "declare_external_evidence":
      exactKeys(object, ["kind", "statement", "detail"], "$command");
      stringValue(
        member(object, "statement", "$command"),
        "$command.statement",
      );
  }
}

export function assertActorDefinitionShape(
  value: unknown,
): asserts value is ActorDefinition {
  assertCanonicalJson(value, "$definition");
  assertActorDefinition(value, "$definition");
}
