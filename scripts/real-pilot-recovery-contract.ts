import assert from "node:assert/strict";
import { parseRealPilotRehearsal } from "./real-pilot-rehearsal-mode.js";
import type { ConsumptionLedgerFingerprint } from "./sql-consumption-preservation.js";

export const realPilotRecoveryConfirmation = "synthetic-real-pilot-recovery-only";
export const realPilotSourcePattern = /^alvitra_real_pilot_[a-f0-9]{32}$/u;

/** Pure admission: never accepts an operational URL, existing target or arbitrary file path. */
export function parseRealPilotRecovery(
  args: readonly string[],
  environment: Readonly<Record<string, string | undefined>>
) {
  assert.equal(environment.REAL_PILOT_RECOVERY_CONFIRMATION, realPilotRecoveryConfirmation);
  assert.equal(args.length, 3);
  const stage = args[0];
  assert.ok(stage === "--prepare" || stage === "--verify");
  assert.ok(args[1]?.startsWith("--source="));
  const sourceDatabase = args[1]!.slice("--source=".length);
  assert.match(sourceDatabase, realPilotSourcePattern);
  const { adminUrl } = parseRealPilotRehearsal([args[2]!], environment);
  return Object.freeze({
    stage,
    adminUrl,
    sourceDatabase,
    restoreDatabase: sourceDatabase.replace("alvitra_real_pilot_", "alvitra_real_pilot_restore_")
  });
}

/** Empty receipts cannot count as proof of preservation. */
export function assertPopulatedPilotLedgers(
  rows: readonly ConsumptionLedgerFingerprint[],
  observed: boolean
) {
  assert.equal(new Set(rows.map((row) => row.table)).size, rows.length);
  const required = [
    "operation_budget_policy",
    "operation_budget_receipts",
    "hosted_call_daily",
    "hosted_call_records",
    ...(observed
      ? [
          "observed_consumption_policy",
          "observed_operation_receipts",
          "operation_consumption_identities"
        ]
      : [])
  ];
  for (const name of required) {
    const row = rows.find((item) => item.table === name);
    assert.ok(
      row && Number.isSafeInteger(row.count) && row.count > 0,
      `Prova não vazia ausente: ${name}`
    );
    assert.match(row.sha256, /^[a-f0-9]{64}$/u);
  }
}
