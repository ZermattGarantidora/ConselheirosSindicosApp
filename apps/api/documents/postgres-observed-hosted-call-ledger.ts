import type { Pool } from "pg";
import {
  HostedCallLedgerError,
  type HostedCallKey,
  type HostedCallLedgerState,
  type HostedCallRecord
} from "./hosted-call-ledger.js";
import {
  createTransactionalObservedHostedCallLedger,
  type ObservedHostedCallLedger
} from "./observed-hosted-call-ledger.js";
import { serializeBudgetValue } from "../security/operation-budget.js";
import {
  validateObservedConsumptionPolicy,
  type ObservedConsumptionPolicy
} from "../security/observed-consumption-state.js";

/** Pool dedicado de menor privilégio; nenhuma conexão é criada ou configurada aqui. */
export function createPostgresObservedHostedCallLedger(options: {
  pool: Pick<Pool, "connect">;
  policy: ObservedConsumptionPolicy;
  authorize?: (key: HostedCallKey) => Promise<boolean>;
}): ObservedHostedCallLedger {
  validateObservedConsumptionPolicy(options.policy);
  const policy = structuredClone(options.policy);
  const create = (requireCurrent: boolean) =>
    createTransactionalObservedHostedCallLedger(async (key, change) => {
      if (
        requireCurrent &&
        (key.policyRevision !== policy.revision ||
          !(await (options.authorize?.(structuredClone(key)) ?? false)))
      )
        throw new HostedCallLedgerError("ledger_unavailable");
      const client = await options.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL ROLE app_observed_ai_executor");
        await client.query("SELECT set_config('app.condominium_id', $1, true)", [
          key.condominiumId
        ]);
        // Sempre a mesma ordem: clock/global, dados do tenant, mutação e COMMIT antes do transporte.
        const control = await client.query<{ last_seen_at: string | number }>(
          "SELECT last_seen_at FROM app.observed_hosted_call_control WHERE singleton = true FOR UPDATE"
        );
        if (control.rows.length !== 1) throw new Error("Guard do ledger ausente.");
        if (requireCurrent) {
          const admitted = await client.query<{ current: boolean }>(
            "SELECT app.observed_consumption_matches($1) AS current",
            [serializeBudgetValue(policy)]
          );
          if (admitted.rows.length !== 1 || admitted.rows[0]?.current !== true)
            throw new HostedCallLedgerError("ledger_unavailable");
        }
        const clock = await client.query<{ time: string | number }>(
          "SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS time"
        );
        const daily = await client.query<{
          period: string;
          currency: "USD" | "BRL";
          committed: string | number;
        }>(
          "SELECT period::text, currency, committed FROM app.observed_hosted_call_daily ORDER BY period, currency LIMIT 10001"
        );
        const calls = await client.query<{ record: HostedCallRecord }>(
          "SELECT record FROM app.observed_hosted_call_records WHERE condominium_id = $1 ORDER BY request_hash LIMIT 10001",
          [key.condominiumId]
        );
        if (calls.rows.some((row) => row.record.condominiumId !== key.condominiumId))
          throw new Error("Escopo incompatível no ledger.");
        const state: HostedCallLedgerState = {
          version: 1,
          lastSeenAt: Number(control.rows[0]!.last_seen_at),
          daily: daily.rows.map((row) => ({
            period: row.period,
            currency: row.currency,
            committed: Number(row.committed)
          })),
          calls: calls.rows.map((row) => structuredClone(row.record))
        };
        const beforeCalls = new Map(
          state.calls.map((row) => [row.requestHash, JSON.stringify(row)])
        );
        const beforeDaily = new Map(
          state.daily.map((row) => [
            JSON.stringify([row.period, row.currency ?? "USD"]),
            row.committed
          ])
        );
        const result = change(state, Number(clock.rows[0]?.time));
        for (const row of state.daily)
          if (
            beforeDaily.get(JSON.stringify([row.period, row.currency ?? "USD"])) !== row.committed
          )
            await client.query(
              "INSERT INTO app.observed_hosted_call_daily(period, committed, currency) VALUES ($1::date, $2, $3) ON CONFLICT (period, currency) DO UPDATE SET committed = EXCLUDED.committed",
              [row.period, row.committed, row.currency ?? "USD"]
            );
        for (const row of state.calls)
          if (beforeCalls.get(row.requestHash) !== JSON.stringify(row))
            await client.query(
              "INSERT INTO app.observed_hosted_call_records(condominium_id, request_hash, record) VALUES ($1::uuid, $2, $3::jsonb) ON CONFLICT (condominium_id, request_hash) DO UPDATE SET record = EXCLUDED.record",
              [key.condominiumId, row.requestHash, JSON.stringify(row)]
            );
        await client.query(
          "UPDATE app.observed_hosted_call_control SET last_seen_at = $1 WHERE singleton = true",
          [state.lastSeenAt]
        );
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          /* Preservar o resultado desconhecido; sem fallback. */
        }
        if (error instanceof HostedCallLedgerError) throw error;
        const message = error instanceof Error ? error.message : "";
        if (message === "call_policy_conflict" || message === "call_uncertain")
          throw new HostedCallLedgerError(message);
        throw new HostedCallLedgerError("ledger_unavailable");
      } finally {
        client.release();
      }
    });
  const guarded = create(true);
  const finalizing = create(false);
  return {
    reserve: guarded.reserve,
    dispatch: guarded.dispatch,
    complete: finalizing.complete,
    uncertain: finalizing.uncertain,
    cancel: guarded.cancel,
    invalidateDocumentVersion: finalizing.invalidateDocumentVersion
  };
}
