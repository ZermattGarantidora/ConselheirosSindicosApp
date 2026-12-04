import {
  budgetDigest,
  budgetScopeKey,
  OperationBudgetError,
  validateBudgetReceipt,
  type StoredBudgetReceipt
} from "./operation-budget.js";
import {
  validateHostedCallState,
  type HostedCallLedgerState
} from "../documents/hosted-call-ledger.js";

export type ObservedConsumptionPolicy = Readonly<{
  version: 3;
  namespace: "real-usd";
  monetaryMode: "observe";
  currency: "USD";
  enabled: boolean;
  approvalReference: string;
  dataPolicyRevision: string;
  revision: string;
  startsAt: string;
  expiresAt: string;
  allowedUserIds: readonly string[];
  scopeDailyOperations: number;
  globalDailyOperations: number;
  scopeConcurrent: number;
  globalConcurrent: number;
}>;
export type ConsumptionIdentity = Readonly<{
  kind: "operation" | "hosted-call";
  key: string;
  namespace: "legacy" | "real-usd";
}>;
export type ObservedConsumptionState = {
  version: 1;
  policy: ObservedConsumptionPolicy;
  operations: StoredBudgetReceipt[];
  hosted: HostedCallLedgerState;
  identities: ConsumptionIdentity[];
};
export type ObservedBudgetLedger = {
  policy: ObservedConsumptionPolicy;
  receipts: StoredBudgetReceipt[];
};
export const observedAmount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 1_000_000_000_000;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const digest = /^[a-f0-9]{64}$/u;
const keys = [
  "version",
  "namespace",
  "monetaryMode",
  "currency",
  "enabled",
  "approvalReference",
  "dataPolicyRevision",
  "revision",
  "startsAt",
  "expiresAt",
  "allowedUserIds",
  "scopeDailyOperations",
  "globalDailyOperations",
  "scopeConcurrent",
  "globalConcurrent"
] as const;

export function observedPolicyRevision(
  policy: Omit<ObservedConsumptionPolicy, "revision">
): string {
  return budgetDigest(policy);
}

export function validateObservedConsumptionPolicy(policy: ObservedConsumptionPolicy): void {
  try {
    const { revision, ...definition } = policy;
    if (
      !policy ||
      Object.keys(policy).length !== keys.length ||
      Object.keys(policy).some((key) => !keys.includes(key as (typeof keys)[number])) ||
      policy.version !== 3 ||
      policy.namespace !== "real-usd" ||
      policy.monetaryMode !== "observe" ||
      policy.currency !== "USD" ||
      typeof policy.enabled !== "boolean" ||
      !digest.test(revision) ||
      revision !== observedPolicyRevision(definition) ||
      ![policy.approvalReference, policy.dataPolicyRevision].every(
        (value) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/u.test(value)
      ) ||
      policy.dataPolicyRevision === "synthetic-only" ||
      new Date(policy.startsAt).toISOString() !== policy.startsAt ||
      new Date(policy.expiresAt).toISOString() !== policy.expiresAt ||
      Date.parse(policy.startsAt) >= Date.parse(policy.expiresAt) ||
      !Array.isArray(policy.allowedUserIds) ||
      !policy.allowedUserIds.length ||
      policy.allowedUserIds.length > 100 ||
      policy.allowedUserIds.some((id) => typeof id !== "string" || !uuid.test(id)) ||
      new Set(policy.allowedUserIds).size !== policy.allowedUserIds.length ||
      [
        policy.scopeDailyOperations,
        policy.globalDailyOperations,
        policy.scopeConcurrent,
        policy.globalConcurrent
      ].some((value) => !observedAmount(value) || value < 1)
    )
      throw new Error();
  } catch {
    throw new OperationBudgetError("unavailable");
  }
}

export function observedPolicyIsCurrent(policy: ObservedConsumptionPolicy, time: number): boolean {
  return (
    policy.enabled &&
    Number.isFinite(time) &&
    time >= Date.parse(policy.startsAt) &&
    time < Date.parse(policy.expiresAt)
  );
}

export function validateConsumptionIdentity(identity: ConsumptionIdentity): void {
  const parts = typeof identity?.key === "string" ? identity.key.split(":") : [];
  if (
    !identity ||
    Object.keys(identity).length !== 3 ||
    Object.keys(identity).some((key) => !["kind", "key", "namespace"].includes(key)) ||
    !["legacy", "real-usd"].includes(identity.namespace) ||
    (identity.kind === "operation"
      ? parts.length !== 3 ||
        !["account", "tenant"].includes(parts[0]!) ||
        !uuid.test(parts[1]!) ||
        !uuid.test(parts[2]!)
      : identity.kind !== "hosted-call" ||
        parts.length !== 2 ||
        !uuid.test(parts[0]!) ||
        !digest.test(parts[1]!))
  )
    throw new OperationBudgetError("unavailable");
}

export function claimConsumptionIdentity(
  identities: ConsumptionIdentity[],
  identity: ConsumptionIdentity,
  recordExists: boolean
): void {
  validateConsumptionIdentity(identity);
  const found = identities.find((row) => row.kind === identity.kind && row.key === identity.key);
  if (found && found.namespace !== identity.namespace) throw new OperationBudgetError("conflict");
  if (found && !recordExists) throw new OperationBudgetError("unknown");
  if (!found && recordExists) throw new OperationBudgetError("unavailable");
  if (!found) identities.push(structuredClone(identity));
}

export function validateObservedConsumptionState(state: ObservedConsumptionState): void {
  validateObservedConsumptionPolicy(state.policy);
  if (
    state.version !== 1 ||
    Object.keys(state).length !== 5 ||
    Object.keys(state).some(
      (key) => !["version", "policy", "operations", "hosted", "identities"].includes(key)
    ) ||
    !Array.isArray(state.operations) ||
    !Array.isArray(state.identities)
  )
    throw new OperationBudgetError("unavailable");
  validateHostedCallState(state.hosted);
  const receipts = new Set<string>();
  for (const row of state.operations) {
    validateBudgetReceipt(row);
    const key = `${budgetScopeKey(row.request.scope)}:${row.request.operationId}`;
    if (
      row.currency !== "USD" ||
      receipts.has(key) ||
      (["reserved", "cancelled"].includes(row.state)
        ? row.tokenHash !== null
        : typeof row.tokenHash !== "string" || !digest.test(row.tokenHash))
    )
      throw new OperationBudgetError("unavailable");
    receipts.add(key);
  }
  const identities = new Set<string>();
  for (const row of state.identities) {
    validateConsumptionIdentity(row);
    const key = `${row.kind}:${row.key}`;
    if (identities.has(key)) throw new OperationBudgetError("unavailable");
    identities.add(key);
  }
  if (
    state.hosted.calls.some((row) => row.currency !== "USD") ||
    state.hosted.daily.some((row) => row.currency !== "USD")
  )
    throw new OperationBudgetError("unavailable");
}
