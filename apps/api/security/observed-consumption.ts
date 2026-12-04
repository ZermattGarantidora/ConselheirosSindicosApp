import {
  budgetDigest,
  budgetScopeKey,
  createBudgetedOperationRunner,
  OperationBudgetError,
  snapshotBudgetRequest,
  type BudgetRequest,
  type OperationBudgetStore
} from "./operation-budget.js";
import { hostedOperationId } from "./hosted-operation-budget.js";
import {
  HostedCallLedgerError,
  type HostedCallKey,
  type HostedCallRecord
} from "../documents/hosted-call-ledger.js";
import {
  createTransactionalObservedHostedCallLedger,
  type ObservedHostedCallLedger,
  type ObservedHostedQuote
} from "../documents/observed-hosted-call-ledger.js";
import { mutateObservedBudgetLedger } from "./observed-operation-budget.js";
import {
  claimConsumptionIdentity,
  observedPolicyIsCurrent,
  validateConsumptionIdentity,
  validateObservedConsumptionPolicy,
  validateObservedConsumptionState,
  type ConsumptionIdentity,
  type ObservedConsumptionPolicy,
  type ObservedConsumptionState
} from "./observed-consumption-state.js";

export type ObservedConsumptionPorts = Readonly<{
  namespace: "real-usd";
  currency: "USD";
  monetaryMode: "observe";
  operationStore: OperationBudgetStore;
  callLedger: ObservedHostedCallLedger;
  isCurrent(policy: ObservedConsumptionPolicy): Promise<boolean>;
}>;
type HostedMetadata = Omit<HostedCallRecord, "resultJson">;
export type ObservedConsumptionCheckpoint = Readonly<{
  version: 1;
  namespace: "real-usd";
  operations: ObservedConsumptionState["operations"];
  identities: readonly ConsumptionIdentity[];
  hosted: Omit<ObservedConsumptionState["hosted"], "calls"> & { calls: HostedMetadata[] };
}>;
const operationKey = (request: BudgetRequest) =>
  `${budgetScopeKey(request.scope)}:${request.operationId}`;
const callKey = (key: Pick<HostedCallKey, "condominiumId" | "requestHash">) =>
  `${key.condominiumId}:${key.requestHash}`;
function hostedMetadata(row: HostedCallRecord): HostedMetadata {
  return {
    condominiumId: row.condominiumId,
    requestHash: row.requestHash,
    ...(row.policyRevision === undefined ? {} : { policyRevision: row.policyRevision }),
    owner: row.owner,
    period: row.period,
    currency: row.currency,
    tariffVersion: row.tariffVersion,
    commitment: row.commitment,
    leaseUntil: row.leaseUntil,
    status: row.status,
    documentVersionIds: row.documentVersionIds,
    ...(row.resultSha256 === undefined ? {} : { resultSha256: row.resultSha256 })
  };
}

/** Synthetic transaction backend only. Production never selects this as a fallback. */
export function createSyntheticObservedConsumption(options: {
  confirmation: "synthetic-only";
  policy: ObservedConsumptionPolicy;
  state?: ObservedConsumptionState;
  authorizeOperation?: (request: BudgetRequest) => Promise<boolean>;
  authorizeHostedCall?: (key: HostedCallKey) => Promise<boolean>;
  now?: () => Date;
}) {
  if (options.confirmation !== "synthetic-only") throw new OperationBudgetError("denied");
  validateObservedConsumptionPolicy(options.policy);
  let state: ObservedConsumptionState = structuredClone(
    options.state ?? {
      version: 1,
      policy: options.policy,
      operations: [],
      identities: [],
      hosted: { version: 1, lastSeenAt: 0, calls: [], daily: [] }
    }
  );
  validateObservedConsumptionState(state);
  if (budgetDigest(state.policy) !== budgetDigest(options.policy))
    throw new OperationBudgetError("unavailable");
  const now = options.now ?? (() => new Date());
  let queue: Promise<unknown> = Promise.resolve();
  const transact = <T>(
    change: (draft: ObservedConsumptionState, time: number) => T
  ): Promise<T> => {
    const result = queue.then(() => {
      const draft = structuredClone(state);
      validateObservedConsumptionState(draft);
      const value = change(draft, now().getTime());
      validateObservedConsumptionState(draft);
      state = draft;
      return value;
    });
    queue = result.catch(() => undefined);
    return result;
  };
  const authorizeOperation = options.authorizeOperation ?? (async () => false);
  const authorizeHosted = options.authorizeHostedCall ?? (async () => false);
  const operationStore: OperationBudgetStore = {
    async mutate(action, request, details = {}) {
      request = snapshotBudgetRequest(request);
      if (!["complete", "unknown"].includes(action) && !(await authorizeOperation(request)))
        throw new OperationBudgetError("denied");
      return transact((draft, time) => {
        const key = operationKey(request);
        const existed = draft.operations.some((row) => operationKey(row.request) === key);
        claimConsumptionIdentity(
          draft.identities,
          { kind: "operation", key, namespace: "real-usd" },
          existed
        );
        return mutateObservedBudgetLedger(
          { policy: draft.policy, receipts: draft.operations },
          action,
          request,
          details,
          new Date(time)
        );
      });
    }
  };
  const inner = createTransactionalObservedHostedCallLedger((key, change) =>
    transact((draft, time) => {
      const existed = draft.hosted.calls.some((row) => callKey(row) === callKey(key));
      const result = change(draft.hosted, time);
      if (existed || draft.hosted.calls.some((row) => callKey(row) === callKey(key))) {
        try {
          claimConsumptionIdentity(
            draft.identities,
            { kind: "hosted-call", key: callKey(key), namespace: "real-usd" },
            existed
          );
        } catch (error) {
          throw new HostedCallLedgerError(
            error instanceof OperationBudgetError && error.code === "unknown"
              ? "call_uncertain"
              : "call_policy_conflict"
          );
        }
      }
      return result;
    })
  );
  const permitHosted = async (key: HostedCallKey) => {
    if (
      !(await authorizeHosted(key)) ||
      !(await transact(
        (draft, time) =>
          observedPolicyIsCurrent(draft.policy, time) &&
          key.policyRevision === draft.policy.revision
      ))
    )
      throw new HostedCallLedgerError("ledger_unavailable");
  };
  const callLedger: ObservedHostedCallLedger = {
    async reserve(key, quote) {
      await permitHosted(key);
      return inner.reserve(key, quote);
    },
    async dispatch(key, owner) {
      await permitHosted(key);
      return inner.dispatch(key, owner);
    },
    complete: inner.complete,
    uncertain: inner.uncertain,
    cancel: inner.cancel,
    invalidateDocumentVersion: inner.invalidateDocumentVersion
  };
  const ports: ObservedConsumptionPorts = {
    namespace: "real-usd",
    currency: "USD",
    monetaryMode: "observe",
    operationStore,
    callLedger,
    isCurrent: (policy) =>
      transact(
        (draft, time) =>
          budgetDigest(draft.policy) === budgetDigest(policy) &&
          observedPolicyIsCurrent(draft.policy, time)
      )
  };
  return {
    ports,
    async snapshot(): Promise<ObservedConsumptionState> {
      await queue;
      return structuredClone(state);
    },
    async configure(policy: ObservedConsumptionPolicy): Promise<void> {
      validateObservedConsumptionPolicy(policy);
      await transact((draft) => {
        draft.policy = structuredClone(policy);
      });
    },
    async registerLegacyIdentity(identity: Omit<ConsumptionIdentity, "namespace">): Promise<void> {
      const value: ConsumptionIdentity = { ...identity, namespace: "legacy" };
      validateConsumptionIdentity(value);
      await transact((draft) => {
        const previous = draft.identities.find(
          (row) => row.kind === value.kind && row.key === value.key
        );
        if (previous && previous.namespace !== "legacy") throw new OperationBudgetError("conflict");
        if (!previous) draft.identities.push(value);
      });
    }
  };
}

/** Explicit private injection only; no env flag, pricing default, connection or positive startup. */
export function createObservedConsumptionControls(
  options: {
    policy?: ObservedConsumptionPolicy;
    ports?: ObservedConsumptionPorts;
    authorize?: (request: BudgetRequest) => Promise<boolean>;
    now?: () => Date;
  } = {}
) {
  const policy = options.policy && structuredClone(options.policy);
  if (policy) validateObservedConsumptionPolicy(policy);
  const ports = options.ports;
  const now = options.now ?? (() => new Date());
  const assertCurrentWindow = () => {
    if (!policy || !observedPolicyIsCurrent(policy, now().getTime()))
      throw new OperationBudgetError("denied");
  };
  const permit = async (request: BudgetRequest) => {
    if (
      !policy ||
      !ports ||
      ports.namespace !== "real-usd" ||
      ports.currency !== "USD" ||
      ports.monetaryMode !== "observe" ||
      !observedPolicyIsCurrent(policy, now().getTime()) ||
      request.policyRevision !== policy.revision ||
      !policy.allowedUserIds.includes(request.scope.userId) ||
      !(await (options.authorize?.(structuredClone(request)) ?? false)) ||
      !(await ports.isCurrent(policy))
    )
      throw new OperationBudgetError("denied");
    assertCurrentWindow();
  };
  const runner = () =>
    createBudgetedOperationRunner({
      store: ports?.operationStore ?? {
        async mutate() {
          throw new OperationBudgetError("denied");
        }
      },
      authorize: async (request) => {
        await permit(request);
        return true;
      }
    });
  return {
    async executeOperation<T>(request: BudgetRequest, operation: () => Promise<T>): Promise<T> {
      request = snapshotBudgetRequest(request);
      return runner().execute(request, async () => {
        await permit(request);
        assertCurrentWindow();
        const value = await operation();
        return {
          value,
          outputHash: budgetDigest(value),
          actualCostMicrounits: request.maximumCostMicrounits
        };
      });
    },
    async executeDocument<T>(
      input: {
        request: BudgetRequest;
        key: HostedCallKey;
        quote: ObservedHostedQuote;
      },
      operation: () => Promise<T>
    ): Promise<T> {
      const { request, key, quote } = structuredClone(input);
      await permit(request);
      if (
        request.scope.kind !== "tenant" ||
        request.scope.condominiumId !== key.condominiumId ||
        request.operationId !== hostedOperationId(key.condominiumId, key.requestHash) ||
        request.payloadHash !== key.requestHash ||
        request.policyRevision !== key.policyRevision ||
        request.maximumCostMicrounits !== quote.maximumCostMicrounits ||
        quote.currency !== "USD"
      )
        throw new OperationBudgetError("denied");
      const reserved = await ports!.operationStore.mutate("reserve", request);
      const call = await ports!.callLedger.reserve(key, quote);
      if (call.status === "completed") {
        if (!["completed", "started", "unknown"].includes(reserved.receipt.state))
          throw new OperationBudgetError("unknown");
        await permit(request);
        return structuredClone(call.value) as T;
      }
      try {
        if (reserved.receipt.state !== "reserved")
          throw new OperationBudgetError(
            reserved.receipt.state === "unknown" ? "unknown" : "in_progress"
          );
        return await runner().execute(request, async () => {
          await permit(request);
          await ports!.callLedger.dispatch(key, call.owner);
          try {
            await permit(request);
            assertCurrentWindow();
            const value = await operation();
            await ports!.callLedger.complete(key, call.owner, value);
            return {
              value,
              outputHash: budgetDigest(value),
              actualCostMicrounits: quote.maximumCostMicrounits
            };
          } catch (error) {
            await ports!.callLedger.uncertain(key, call.owner).catch(() => undefined);
            throw error;
          }
        });
      } catch (error) {
        await ports!.callLedger.cancel(key, call.owner).catch(() => undefined);
        throw error;
      }
    }
  };
}

export function observedConsumptionCheckpoint(
  state: ObservedConsumptionState
): ObservedConsumptionCheckpoint {
  validateObservedConsumptionState(state);
  return structuredClone({
    version: 1,
    namespace: "real-usd",
    operations: state.operations,
    identities: state.identities,
    hosted: {
      version: 1,
      lastSeenAt: state.hosted.lastSeenAt,
      daily: state.hosted.daily.map(({ period, currency, committed }) => ({
        period,
        ...(currency === undefined ? {} : { currency }),
        committed
      })),
      calls: state.hosted.calls.map(hostedMetadata)
    }
  });
}

/** A missing result is quarantined; the checkpoint never reconstructs content or permits redispatch. */
export function restoreObservedConsumption(
  snapshot: ObservedConsumptionState,
  checkpoint: ObservedConsumptionCheckpoint
): ObservedConsumptionState {
  validateObservedConsumptionState(snapshot);
  if (
    checkpoint.version !== 1 ||
    checkpoint.namespace !== "real-usd" ||
    checkpoint.hosted.lastSeenAt < snapshot.hosted.lastSeenAt
  )
    throw new OperationBudgetError("unavailable");
  const restored = structuredClone(snapshot);
  for (const row of snapshot.operations) {
    const current = checkpoint.operations.find(
      (entry) => operationKey(entry.request) === operationKey(row.request)
    );
    if (
      !current ||
      current.fingerprint !== row.fingerprint ||
      current.currency !== row.currency ||
      current.updatedAt < row.updatedAt ||
      (row.state === "completed" &&
        (current.state !== "completed" ||
          current.outputHash !== row.outputHash ||
          current.actualCostMicrounits !== row.actualCostMicrounits)) ||
      (row.state === "unknown" && !["unknown", "completed"].includes(current.state)) ||
      (row.state === "started" && ["reserved", "cancelled"].includes(current.state))
    )
      throw new OperationBudgetError("conflict");
  }
  for (const row of snapshot.identities) {
    const current = checkpoint.identities.find(
      (entry) => entry.kind === row.kind && entry.key === row.key
    );
    if (!current || current.namespace !== row.namespace) throw new OperationBudgetError("conflict");
  }
  for (const row of snapshot.hosted.calls)
    if (!checkpoint.hosted.calls.some((entry) => callKey(entry) === callKey(row)))
      throw new OperationBudgetError("conflict");
  for (const row of snapshot.hosted.daily) {
    const current = checkpoint.hosted.daily.find(
      (entry) => entry.period === row.period && entry.currency === row.currency
    );
    if (!current || !Number.isSafeInteger(current.committed) || current.committed < row.committed)
      throw new OperationBudgetError("conflict");
  }
  restored.operations = structuredClone(checkpoint.operations);
  restored.identities = structuredClone([...checkpoint.identities]);
  restored.hosted = structuredClone({
    ...checkpoint.hosted,
    calls: checkpoint.hosted.calls.map((metadata) => {
      const previous = snapshot.hosted.calls.find((row) => callKey(row) === callKey(metadata));
      if (
        previous &&
        (previous.currency !== metadata.currency ||
          previous.policyRevision !== metadata.policyRevision ||
          previous.commitment !== metadata.commitment ||
          (previous.status !== "reserved" && previous.owner !== metadata.owner) ||
          (previous.status === "completed" &&
            (metadata.status !== "completed" || previous.resultSha256 !== metadata.resultSha256)) ||
          (previous.status === "uncertain" &&
            !["uncertain", "completed", "invalidated"].includes(metadata.status)) ||
          (previous.status === "dispatched" && ["reserved", "cancelled"].includes(metadata.status)))
      )
        throw new OperationBudgetError("conflict");
      if (
        metadata.status === "completed" &&
        previous?.status === "completed" &&
        metadata.resultSha256 === previous.resultSha256
      )
        return previous;
      const result: HostedCallRecord = hostedMetadata(metadata);
      delete result.resultJson;
      delete result.resultSha256;
      if (["completed", "dispatched", "uncertain"].includes(result.status))
        result.status = "uncertain";
      return result;
    })
  });
  validateObservedConsumptionState(restored);
  return restored;
}

export function observedConsumptionSummary(state: ObservedConsumptionState) {
  validateObservedConsumptionState(state);
  const sum = (values: number[]) =>
    values.reduce((total, value) => {
      const next = total + value;
      if (!Number.isSafeInteger(next)) throw new OperationBudgetError("unavailable");
      return next;
    }, 0);
  return {
    namespace: "real-usd" as const,
    currency: "USD" as const,
    operations: state.operations.length,
    committedUpperBoundMicrounits: sum(
      state.operations.map((row) =>
        row.state === "cancelled" ? 0 : row.request.maximumCostMicrounits
      )
    ),
    accountedCompletionMicrounits: sum(
      state.operations.map((row) => row.actualCostMicrounits ?? 0)
    ),
    observedProviderBillMicrounits: null,
    billingObservation: "not-observed" as const
  };
}
