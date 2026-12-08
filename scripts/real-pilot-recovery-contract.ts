import assert from "node:assert/strict";
import { parseRealPilotRehearsal } from "./real-pilot-rehearsal-mode.js";
import type { ConsumptionLedgerFingerprint } from "./sql-consumption-preservation.js";
import { budgetDigest, serializeBudgetValue } from "../apps/api/security/operation-budget.js";
import type { RecoveryInventory } from "./pilot-recovery.js";

export const allowedUsersCheckIdentity =
  "observed_consumption_policy.observed_consumption_policy_allowed_user_ids_check";
export const allowedUsersCheckForms = Object.freeze([
  "CHECK ((((cardinality(allowed_user_ids) >= 1) AND (cardinality(allowed_user_ids) <= 100)) AND (array_position(allowed_user_ids, NULL::uuid) IS NULL)))",
  "CHECK (((cardinality(allowed_user_ids) >= 1) AND (cardinality(allowed_user_ids) <= 100) AND (array_position(allowed_user_ids, NULL::uuid) IS NULL)))"
]);

/** Only the two fully recognized PostgreSQL 17 serializations are equivalent. */
export function normalizeKnownRecoveryCheck(inventory: RecoveryInventory): RecoveryInventory {
  const copy = structuredClone(inventory);
  for (const row of copy.catalog) {
    const definition = row.definition as { definition?: unknown; validated?: unknown } | undefined;
    if (
      row.kind === "constraint" &&
      row.identity === allowedUsersCheckIdentity &&
      definition?.validated === true &&
      typeof definition.definition === "string" &&
      allowedUsersCheckForms.includes(definition.definition)
    )
      definition.definition = allowedUsersCheckForms[1];
  }
  return copy;
}

/** Never evaluate arbitrary catalog text: exact identity, validity, definition and NOT NULL. */
export function allowedUsersCheckPredicate(inventory: RecoveryInventory): string {
  const rows = inventory.catalog.filter(
    (row) => row.kind === "constraint" && row.identity === allowedUsersCheckIdentity
  );
  assert.equal(rows.length, 1);
  const definition = rows[0]!.definition as { definition?: unknown; validated?: unknown };
  assert.equal(definition.validated, true);
  assert.ok(
    typeof definition.definition === "string" &&
      allowedUsersCheckForms.includes(definition.definition)
  );
  const column = inventory.catalog.find(
    (row) =>
      row.kind === "column" && row.identity === "observed_consumption_policy.allowed_user_ids"
  );
  assert.equal((column?.definition as { notNull?: boolean } | undefined)?.notNull, true);
  return definition.definition.slice("CHECK (".length, -1);
}

/** Diagnostic paths/hashes only. Keeps the strict inventory assertion unchanged. */
export function summarizeRecoveryInventoryDifference(expected: unknown, actual: unknown) {
  const paths: string[] = [];
  const visit = (left: unknown, right: unknown, at: string) => {
    if (serializeBudgetValue(left) === serializeBudgetValue(right)) return;
    if (left && right && typeof left === "object" && typeof right === "object") {
      const a = left as Record<string, unknown>,
        b = right as Record<string, unknown>;
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (paths.length >= 30) break;
        if (!(key in a) || !(key in b)) paths.push(`${at}.${key}`);
        else visit(a[key], b[key], `${at}.${key}`);
      }
    } else paths.push(at);
  };
  visit(expected, actual, "inventory");
  return {
    rawEqual: JSON.stringify(expected) === JSON.stringify(actual),
    canonicalEqual: serializeBudgetValue(expected) === serializeBudgetValue(actual),
    expectedCanonicalSha256: budgetDigest(expected),
    actualCanonicalSha256: budgetDigest(actual),
    changedPaths: paths
  };
}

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
