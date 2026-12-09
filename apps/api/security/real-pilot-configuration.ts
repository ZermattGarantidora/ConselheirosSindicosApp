import { lstatSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { budgetDigest, serializeBudgetValue } from "./operation-budget.js";
import {
  observedApiExecutionConfiguration,
  type ObservedApiExecutionConfiguration,
  type ObservedApiRuntimeInput
} from "./observed-execution.js";
import type { PersistentExecutionPolicy } from "./persistent-execution.js";

export type RealPilotCapabilities = Readonly<{
  version: 1;
  approvalReference: string;
  executionPolicyRevision: string;
  consumptionPolicyRevision: string;
  dataPolicyRevision: string;
  startsAt: string;
  expiresAt: string;
  allowedUserIds: readonly string[];
  supportRecipientIds: readonly string[];
  ocr: Readonly<{
    model: "gpt-5.6-luna";
    maximumPages: 10;
    maximumInputBytes: number;
    maximumOutputTokens: number;
    maximumCostMicrounits: number;
    estimateReference: string;
  }>;
  authoring: Readonly<{
    model: string;
    writeMaximumCostMicrounits: number;
    reviewMaximumCostMicrounits: number;
    estimateReference: string;
  }>;
  revision: string;
}>;
export type RealPilotConfiguration = Readonly<{
  observed: ObservedApiExecutionConfiguration;
  input: ObservedApiRuntimeInput;
  capabilities: RealPilotCapabilities;
}>;
export type RealPilotFile = Readonly<{
  version: 1;
  executionPolicy: PersistentExecutionPolicy;
  observedExecution: ObservedApiRuntimeInput;
  capabilities: RealPilotCapabilities;
}>;
const known = new WeakSet<object>();
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: readonly string[]) =>
  keys.length === Object.keys(v).length && keys.every((k) => Object.hasOwn(v, k));
const reference = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/u.test(v) &&
  !/pending|placeholder|replace|not-approved/iu.test(v);
const ids = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.length > 0 &&
  v.length <= 20 &&
  v.every(
    (x) =>
      typeof x === "string" &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(x)
  ) &&
  new Set(v).size === v.length;
const amount = (v: unknown) => Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= 1e12;
const invalid = () =>
  new Error("Preparação real incompleta ou incompatível; nenhum serviço foi iniciado.");
export const realPilotCapabilitiesRevision = (
  definition: Omit<RealPilotCapabilities, "revision">
) => budgetDigest(definition);

/** Private configuration only. Hashes identify a proposal; database approval remains mandatory. */
export function realPilotConfiguration(
  environment: NodeJS.ProcessEnv,
  input: ObservedApiRuntimeInput,
  raw: unknown,
  now: () => number = Date.now
): RealPilotConfiguration {
  try {
    const observed = observedApiExecutionConfiguration(environment, input, now);
    if (
      !observed ||
      !object(raw) ||
      !exact(raw, [
        "version",
        "approvalReference",
        "executionPolicyRevision",
        "consumptionPolicyRevision",
        "dataPolicyRevision",
        "startsAt",
        "expiresAt",
        "allowedUserIds",
        "supportRecipientIds",
        "ocr",
        "authoring",
        "revision"
      ])
    )
      throw invalid();
    const { revision, ...definition } = raw;
    const { ocr, authoring } = raw;
    if (
      raw.version !== 1 ||
      !reference(raw.approvalReference) ||
      !reference(raw.dataPolicyRevision) ||
      !reference(observed.execution.policy.approvalReference) ||
      !reference(observed.consumption.approvalReference) ||
      !reference(observed.binding.approvalReference) ||
      raw.executionPolicyRevision !== observed.execution.revision ||
      raw.consumptionPolicyRevision !== observed.consumption.revision ||
      raw.dataPolicyRevision !== observed.consumption.dataPolicyRevision ||
      raw.startsAt !== observed.consumption.startsAt ||
      raw.expiresAt !== observed.consumption.expiresAt ||
      !ids(raw.allowedUserIds) ||
      raw.allowedUserIds.length !== 2 ||
      serializeBudgetValue(raw.allowedUserIds) !==
        serializeBudgetValue(observed.consumption.allowedUserIds) ||
      !ids(raw.supportRecipientIds) ||
      raw.supportRecipientIds.some((id) => (raw.allowedUserIds as string[]).includes(id)) ||
      !object(ocr) ||
      !exact(ocr, [
        "model",
        "maximumPages",
        "maximumInputBytes",
        "maximumOutputTokens",
        "maximumCostMicrounits",
        "estimateReference"
      ]) ||
      ocr.model !== "gpt-5.6-luna" ||
      ocr.maximumPages !== 10 ||
      !Number.isSafeInteger(ocr.maximumInputBytes) ||
      Number(ocr.maximumInputBytes) < 1 ||
      Number(ocr.maximumInputBytes) > 25 * 1024 * 1024 ||
      !Number.isSafeInteger(ocr.maximumOutputTokens) ||
      Number(ocr.maximumOutputTokens) < 1 ||
      Number(ocr.maximumOutputTokens) > 16000 ||
      !amount(ocr.maximumCostMicrounits) ||
      !reference(ocr.estimateReference) ||
      ocr.estimateReference.length > 100 ||
      !object(authoring) ||
      !exact(authoring, [
        "model",
        "writeMaximumCostMicrounits",
        "reviewMaximumCostMicrounits",
        "estimateReference"
      ]) ||
      authoring.model !== observed.execution.policy.answerModel ||
      !amount(authoring.writeMaximumCostMicrounits) ||
      !amount(authoring.reviewMaximumCostMicrounits) ||
      !reference(authoring.estimateReference) ||
      authoring.estimateReference.length > 100 ||
      revision !== budgetDigest(definition) ||
      environment.DOCUMENT_WORKER_IN_API?.trim().toLowerCase() === "true" ||
      environment.ALVITRA_DEMO_WEB_SEARCH_ENABLED?.trim().toLowerCase() === "true"
    )
      throw invalid();
    const capabilities = structuredClone(raw) as unknown as RealPilotCapabilities;
    const configuration = Object.freeze({ observed, input: structuredClone(input), capabilities });
    Object.freeze(capabilities.allowedUserIds);
    Object.freeze(capabilities.supportRecipientIds);
    Object.freeze(capabilities.ocr);
    Object.freeze(capabilities.authoring);
    Object.freeze(capabilities);
    Object.freeze(configuration.input.binding);
    Object.freeze(configuration.input.consumptionPolicy.allowedUserIds);
    Object.freeze(configuration.input.consumptionPolicy);
    Object.freeze(configuration.input);
    known.add(configuration);
    return configuration;
  } catch {
    throw invalid();
  }
}
export function assertRealPilotConfiguration(configuration: RealPilotConfiguration): void {
  if (!known.has(configuration)) throw invalid();
}

export function parseRealPilotFile(
  bytes: string,
  environment: NodeJS.ProcessEnv,
  now: () => number = Date.now
) {
  try {
    if (Buffer.byteLength(bytes) > 131072) throw invalid();
    const value: unknown = JSON.parse(bytes);
    if (
      !object(value) ||
      !exact(value, ["version", "executionPolicy", "observedExecution", "capabilities"]) ||
      value.version !== 1
    )
      throw invalid();
    const existing = environment.ALVITRA_PERSISTENT_EXECUTION_POLICY;
    if (
      existing !== undefined &&
      serializeBudgetValue(JSON.parse(existing)) !== serializeBudgetValue(value.executionPolicy)
    )
      throw invalid();
    const preparedEnvironment = {
      ...environment,
      ALVITRA_PERSISTENT_EXECUTION_POLICY: JSON.stringify(value.executionPolicy)
    };
    const configuration = realPilotConfiguration(
      preparedEnvironment,
      value.observedExecution as ObservedApiRuntimeInput,
      value.capabilities,
      now
    );
    return { environment: preparedEnvironment, configuration };
  } catch {
    throw invalid();
  }
}

/** Read one explicit private file; no .env, output, credential generation, pool or listener. */
export function readRealPilotFile(
  file: string,
  environment: NodeJS.ProcessEnv,
  now: () => number = Date.now
) {
  try {
    if (!isAbsolute(file)) throw invalid();
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 131072) throw invalid();
    return parseRealPilotFile(readFileSync(file, "utf8"), environment, now);
  } catch {
    throw invalid();
  }
}
