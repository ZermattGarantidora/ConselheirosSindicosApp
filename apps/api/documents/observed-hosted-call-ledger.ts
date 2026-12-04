import { randomUUID } from "node:crypto";
import {
  HostedCallLedgerError,
  hostedCallResultHash,
  validateHostedCallState,
  type HostedCallLedger,
  type HostedCallKey,
  type HostedCallReservation,
  type HostedCallRecord,
  type HostedCallLedgerState,
  type HostedCallLedgerTransaction
} from "./hosted-call-ledger.js";
export type ObservedHostedQuote = Readonly<{
  currency: "USD";
  tariffVersion: string;
  maximumCostMicrounits: number;
}>;
export type ObservedHostedCallLedger = Omit<HostedCallLedger, "reserve"> & {
  reserve(key: HostedCallKey, quote: ObservedHostedQuote): Promise<HostedCallReservation>;
};
const positive = (value: number) =>
  Number.isSafeInteger(value) && value > 0 && value <= 1_000_000_000_000;
const hashPattern = /^[a-f0-9]{64}$/u;
/** Namespace USD: mesmas transições/replay do legado, sem impor caps monetários. */
export function createTransactionalObservedHostedCallLedger(
  transact: HostedCallLedgerTransaction
): ObservedHostedCallLedger {
  const checked = async <T>(
    key: HostedCallKey,
    change: (state: HostedCallLedgerState, time: number) => T
  ) => {
    try {
      if (
        !key.condominiumId.trim() ||
        key.condominiumId.length > 200 ||
        typeof key.policyRevision !== "string" ||
        !key.policyRevision.trim() ||
        key.policyRevision.length > 160 ||
        !hashPattern.test(key.requestHash)
      )
        throw new Error();
      return await transact(key, (state, time) => {
        validateHostedCallState(state);
        if (
          state.calls.some((row) => row.currency !== "USD") ||
          state.daily.some((row) => row.currency !== "USD")
        )
          throw new Error();
        if (
          key.documentVersionIds !== undefined &&
          (!Array.isArray(key.documentVersionIds) ||
            key.documentVersionIds.length > 50 ||
            key.documentVersionIds.some((id) => typeof id !== "string" || !id || id.length > 200))
        )
          throw new Error();
        if (!Number.isSafeInteger(time) || time < state.lastSeenAt) throw new Error();
        state.lastSeenAt = time;
        const value = change(state, time);
        // Numeric precision/capacity is a technical guard, never an aggregate financial cap.
        validateHostedCallState(state);
        return value;
      });
    } catch (error) {
      if (error instanceof HostedCallLedgerError) throw error;
      throw new HostedCallLedgerError("ledger_unavailable");
    }
  };
  const find = (state: HostedCallLedgerState, key: HostedCallKey, owner: string) => {
    const row = state.calls.find(
      (item) =>
        item.condominiumId === key.condominiumId &&
        item.requestHash === key.requestHash &&
        item.owner === owner
    );
    if (!row) throw new HostedCallLedgerError("ledger_unavailable");
    if (row.policyRevision !== key.policyRevision)
      throw new HostedCallLedgerError("call_policy_conflict");
    return row;
  };
  return {
    reserve: (key, budget) =>
      checked(key, (state, time) => {
        if (
          !budget ||
          Object.keys(budget).length !== 3 ||
          Object.keys(budget).some(
            (name) => !["currency", "tariffVersion", "maximumCostMicrounits"].includes(name)
          ) ||
          budget.currency !== "USD" ||
          typeof budget.tariffVersion !== "string" ||
          !budget.tariffVersion.trim() ||
          budget.tariffVersion.length > 100 ||
          !positive(budget.maximumCostMicrounits)
        )
          throw new Error();
        const previous = state.calls.find(
          (row) => row.condominiumId === key.condominiumId && row.requestHash === key.requestHash
        );
        if (
          previous &&
          (previous.policyRevision !== key.policyRevision || previous.currency !== budget.currency)
        )
          throw new HostedCallLedgerError("call_policy_conflict");
        if (previous && previous.status !== "cancelled") {
          if (previous.status === "invalidated")
            throw new HostedCallLedgerError("call_invalidated");
          if (previous.status === "completed")
            return {
              status: "completed" as const,
              value: JSON.parse(previous.resultJson!) as unknown
            };
          if (
            previous.status === "uncertain" ||
            (previous.status === "dispatched" && previous.leaseUntil <= time)
          )
            throw new HostedCallLedgerError("call_uncertain");
          if (previous.leaseUntil > time || previous.status === "dispatched")
            throw new HostedCallLedgerError("call_in_progress");
          // Sem envio, a retomada conserva a identidade e contabiliza a reserva no dia/tarifa atuais.
          state.daily.find(
            (row) => row.period === previous.period && (row.currency ?? "USD") === previous.currency
          )!.committed -= previous.commitment;
          previous.status = "cancelled";
        }
        const period = new Date(time).toISOString().slice(0, 10);
        let daily = state.daily.find(
          (row) => row.period === period && (row.currency ?? "USD") === budget.currency
        );
        if (state.calls.length >= 10_000 || state.daily.length >= 10_000) throw new Error();
        if (!daily) {
          daily = { period, currency: budget.currency, committed: 0 };
          state.daily.push(daily);
        }
        daily.committed += budget.maximumCostMicrounits;
        const record: HostedCallRecord = {
          ...key,
          documentVersionIds: [...(key.documentVersionIds ?? [])],
          owner: randomUUID(),
          status: "reserved",
          period,
          currency: budget.currency,
          tariffVersion: budget.tariffVersion,
          commitment: budget.maximumCostMicrounits,
          leaseUntil: time + 120_000
        };
        if (previous) Object.assign(previous, record);
        else state.calls.push(record);
        return { status: "reserved" as const, owner: record.owner };
      }),
    dispatch: (key, owner) =>
      checked(key, (state, time) => {
        const row = find(state, key, owner);
        if (row.status !== "reserved" || row.leaseUntil <= time) throw new Error();
        row.status = "dispatched";
        row.leaseUntil = time + 120_000;
      }),
    complete: (key, owner, value) =>
      checked(key, (state) => {
        const row = find(state, key, owner);
        if (row.status !== "dispatched" && row.status !== "uncertain") throw new Error();
        const resultJson = JSON.stringify(value);
        if (typeof resultJson !== "string" || Buffer.byteLength(resultJson) > 1_000_000)
          throw new Error();
        row.resultJson = resultJson;
        row.resultSha256 = hostedCallResultHash(resultJson);
        row.status = "completed";
      }),
    uncertain: (key, owner) =>
      checked(key, (state) => {
        const row = find(state, key, owner);
        if (row.status === "dispatched") row.status = "uncertain";
      }),
    cancel: (key, owner) =>
      checked(key, (state) => {
        const row = find(state, key, owner);
        if (row.status !== "reserved") throw new Error();
        const daily = state.daily.find(
          (item) => item.period === row.period && (item.currency ?? "USD") === row.currency
        )!;
        daily.committed -= row.commitment;
        row.status = "cancelled";
      }),
    invalidateDocumentVersion: (condominiumId, documentVersionId) =>
      checked(
        { condominiumId, requestHash: "0".repeat(64), policyRevision: "invalidation-only" },
        (state) => {
          if (!documentVersionId || documentVersionId.length > 200) throw new Error();
          let affected = 0;
          for (const row of state.calls)
            if (
              row.condominiumId === condominiumId &&
              row.documentVersionIds.includes(documentVersionId) &&
              row.status !== "invalidated"
            ) {
              // Uma reserva cancelada já liberou o valor: conservar somente compromisso zero.
              if (row.status === "cancelled") row.commitment = 0;
              delete row.resultJson;
              delete row.resultSha256;
              row.status = "invalidated";
              affected++;
            }
          return affected;
        }
      )
  };
}
