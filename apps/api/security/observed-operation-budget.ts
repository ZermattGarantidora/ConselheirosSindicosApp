import {
  budgetDigest,
  budgetScopeKey,
  OperationBudgetError,
  publicBudgetReceipt,
  validateBudgetRequest,
  type BudgetAction,
  type BudgetRequest,
  type BudgetDetails,
  type BudgetMutation
} from "./operation-budget.js";
import {
  observedAmount as amount,
  observedPolicyIsCurrent,
  validateObservedConsumptionPolicy,
  type ObservedBudgetLedger
} from "./observed-consumption-state.js";
const digestPattern = /^[a-f0-9]{64}$/u;
/** Spec072/RQ7211: espelha as transições legadas, removendo só as comparações monetárias no namespace USD. */
export function mutateObservedBudgetLedger(
  ledger: ObservedBudgetLedger,
  action: BudgetAction,
  request: BudgetRequest,
  details: BudgetDetails,
  now: Date
): BudgetMutation {
  validateBudgetRequest(request);
  validateObservedConsumptionPolicy(ledger.policy);
  if (
    ["reserve", "start"].includes(action) &&
    (!observedPolicyIsCurrent(ledger.policy, now.getTime()) ||
      !ledger.policy.allowedUserIds.includes(request.scope.userId))
  )
    throw new OperationBudgetError("denied");
  if (!["reserve", "start", "complete", "cancel", "unknown"].includes(action))
    throw new OperationBudgetError("denied");
  const timestamp = now.toISOString();
  if (ledger.receipts.some((row) => row.updatedAt > timestamp))
    throw new OperationBudgetError("unavailable");
  const day = timestamp.slice(0, 10);
  const key = budgetScopeKey(request.scope);
  const existing = ledger.receipts.find(
    (row) =>
      budgetScopeKey(row.request.scope) === key && row.request.operationId === request.operationId
  );
  if (existing && existing.fingerprint !== budgetDigest(request))
    throw new OperationBudgetError("conflict");
  const policy = ledger.policy;
  const tokenHash =
    details.token && /^[A-Za-z0-9_-]{43}$/u.test(details.token)
      ? budgetDigest(details.token)
      : undefined;
  if (
    !["complete", "unknown", "cancel"].includes(action) &&
    (!policy.enabled || request.policyRevision !== policy.revision)
  )
    throw new OperationBudgetError("denied");
  let row = existing;
  if (action === "reserve" && !row) {
    const today = ledger.receipts.filter((entry) => entry.day === day);
    const active = ledger.receipts.filter((entry) =>
      ["reserved", "started", "unknown"].includes(entry.state)
    );
    const local = today.filter((entry) => budgetScopeKey(entry.request.scope) === key);
    if (
      today.length >= policy.globalDailyOperations ||
      local.length >= policy.scopeDailyOperations ||
      active.length >= policy.globalConcurrent ||
      active.filter((entry) => budgetScopeKey(entry.request.scope) === key).length >=
        policy.scopeConcurrent
    )
      throw new OperationBudgetError("limit");
    row = {
      currency: policy.currency,
      request: structuredClone(request),
      fingerprint: budgetDigest(request),
      state: "reserved",
      day,
      createdAt: timestamp,
      updatedAt: timestamp,
      actualCostMicrounits: null,
      outputHash: null,
      tokenHash: null
    };
    ledger.receipts.push(row);
  }
  if (!row) throw new OperationBudgetError("denied");
  let claimed = false;
  if (action === "start" && row.state === "reserved") {
    if (row.day !== day || !tokenHash) throw new OperationBudgetError("denied");
    row.state = "started";
    row.tokenHash = tokenHash;
    claimed = true;
  } else if (action === "cancel") {
    if (!["reserved", "cancelled"].includes(row.state)) throw new OperationBudgetError("conflict");
    row.state = "cancelled";
  } else if (action === "complete" || action === "unknown") {
    if (!tokenHash || row.tokenHash !== tokenHash) throw new OperationBudgetError("denied");
    if (action === "unknown") {
      if (row.state !== "started" && row.state !== "unknown")
        throw new OperationBudgetError("conflict");
      row.state = "unknown";
    } else {
      if (
        !details.outputHash ||
        !digestPattern.test(details.outputHash) ||
        !amount(details.actualCostMicrounits) ||
        details.actualCostMicrounits > row.request.maximumCostMicrounits
      )
        throw new OperationBudgetError("conflict");
      if (row.state === "completed") {
        if (
          row.outputHash !== details.outputHash ||
          row.actualCostMicrounits !== details.actualCostMicrounits
        )
          throw new OperationBudgetError("conflict");
      } else {
        if (row.state !== "started") throw new OperationBudgetError("conflict");
        row.state = "completed";
        row.outputHash = details.outputHash;
        row.actualCostMicrounits = details.actualCostMicrounits;
      }
    }
  }
  row.updatedAt = timestamp;
  return { receipt: publicBudgetReceipt(row), claimed };
}
