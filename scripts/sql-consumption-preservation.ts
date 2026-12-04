import assert from "node:assert/strict";
import type { Client } from "pg";

const legacyTables = [
  "access_login_attempts",
  "hosted_call_control",
  "hosted_call_daily",
  "hosted_call_records",
  "operation_budget_policy",
  "operation_budget_receipts"
] as const;
const observedTables = [
  "observed_consumption_policy",
  "observed_operation_receipts",
  "operation_consumption_identities",
  "hosted_consumption_identities",
  "observed_hosted_call_control",
  "observed_hosted_call_daily",
  "observed_hosted_call_records"
] as const;
export type ConsumptionLedgerFingerprint = Readonly<{
  table: string;
  sha256: string;
  count: number;
}>;
export async function captureConsumptionLedgers(
  client: Pick<Client, "query">,
  includeObserved: boolean
): Promise<readonly ConsumptionLedgerFingerprint[]> {
  const expected = [...legacyTables, ...(includeObserved ? observedTables : [])].sort();
  const tables = await client.query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='app' AND table_type='BASE TABLE'"
  );
  assert(
    expected.every((table) => tables.rows.some((row) => row.table_name === table)),
    "Ledger esperado ausente."
  );
  const result = [];
  for (const table of expected) {
    const value = await client.query<{ sha256: string; count: number }>(
      `SELECT encode(sha256(convert_to(COALESCE(string_agg(to_jsonb(t)::text, E'\\n' ORDER BY to_jsonb(t)::text), ''), 'UTF8')), 'hex') AS sha256, count(*)::int AS count FROM app."${table}" AS t`
    );
    const fingerprint = value.rows[0];
    assert(
      fingerprint &&
        /^[a-f0-9]{64}$/u.test(fingerprint.sha256) &&
        Number.isSafeInteger(fingerprint.count) &&
        fingerprint.count >= 0,
      "Fingerprint indisponível."
    );
    result.push(Object.freeze({ table, ...fingerprint }));
  }
  return Object.freeze(result);
}
export function assertConsumptionLedgersPreserved(
  before: readonly ConsumptionLedgerFingerprint[],
  after: readonly ConsumptionLedgerFingerprint[]
): void {
  assert.deepEqual(
    after,
    before,
    "Casos documentais não podem apagar/reiniciar recibos, cercas ou consumo."
  );
}
