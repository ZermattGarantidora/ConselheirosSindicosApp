import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  assertPopulatedPilotLedgers,
  parseRealPilotRecovery,
  summarizeRecoveryInventoryDifference,
  normalizeKnownRecoveryCheck,
  allowedUsersCheckPredicate,
  allowedUsersCheckForms,
  allowedUsersCheckIdentity
} from "../../scripts/real-pilot-recovery-contract.js";
import { assertRecoveryInventory, type RecoveryInventory } from "../../scripts/pilot-recovery.js";
const environment = {
  REAL_PILOT_SQL_CONFIRMATION: "synthetic-real-pilot-only",
  REAL_PILOT_RECOVERY_CONFIRMATION: "synthetic-real-pilot-recovery-only",
  OBSERVED_EXECUTION_SQL_CONFIRMATION: "synthetic-execution-binding-only",
  OBSERVED_EXECUTION_SQL_ADMIN_URL: "postgresql://postgres:synthetic-only@127.0.0.1:54329/postgres"
};
const source = `alvitra_real_pilot_${"a".repeat(32)}`;
const args = ["--prepare", `--source=${source}`, "--confirm-synthetic-local"];
describe("Spec 088 / AC-8810: admissão da recuperação sintética", () => {
  const inventory = (definition: string): RecoveryInventory => ({
    tables: [],
    sequences: [],
    roles: [],
    extension: { name: "vector", schema: "public", version: "synthetic" },
    catalog: [
      {
        kind: "constraint",
        identity: allowedUsersCheckIdentity,
        definition: { definition, validated: true }
      },
      {
        kind: "column",
        identity: "observed_consumption_policy.allowed_user_ids",
        definition: { notNull: true, type: "uuid[]" }
      }
    ]
  });
  it("normaliza somente as duas formas completas conhecidas, conservando o inventário original", () => {
    const before = inventory(allowedUsersCheckForms[0]!),
      after = inventory(allowedUsersCheckForms[1]!);
    expect(() => assertRecoveryInventory(before, after)).toThrow();
    expect(() =>
      assertRecoveryInventory(
        normalizeKnownRecoveryCheck(before),
        normalizeKnownRecoveryCheck(after)
      )
    ).not.toThrow();
    expect(before.catalog[0]!.definition).toEqual({
      definition: allowedUsersCheckForms[0],
      validated: true
    });
    expect(allowedUsersCheckPredicate(before)).toBe(allowedUsersCheckForms[0]!.slice(7, -1));
  });
  it.each([
    allowedUsersCheckForms[1]!.replace("<= 100", "<= 99"),
    allowedUsersCheckForms[1]!.replace(" AND ", " OR "),
    "CHECK (((cardinality(allowed_user_ids) >= 1) AND (cardinality(allowed_user_ids) <= 100)))"
  ])("mudança real na regra continua reprovada: %s", (definition) => {
    const changed = inventory(definition);
    expect(() => allowedUsersCheckPredicate(changed)).toThrow();
    expect(() =>
      assertRecoveryInventory(
        normalizeKnownRecoveryCheck(inventory(allowedUsersCheckForms[0]!)),
        normalizeKnownRecoveryCheck(changed)
      )
    ).toThrow();
  });
  it.each(["identity", "validated", "notNull"])("não ignora divergência de %s", (field) => {
    const before = inventory(allowedUsersCheckForms[0]!),
      after = inventory(allowedUsersCheckForms[1]!);
    if (field === "identity") {
      before.catalog[0]!.identity = "another_check";
      after.catalog[0]!.identity = "another_check";
    }
    if (field === "validated")
      (after.catalog[0]!.definition as { validated: boolean }).validated = false;
    if (field === "notNull") (after.catalog[1]!.definition as { notNull: boolean }).notNull = false;
    expect(() => allowedUsersCheckPredicate(after)).toThrow();
    expect(() =>
      assertRecoveryInventory(
        normalizeKnownRecoveryCheck(before),
        normalizeKnownRecoveryCheck(after)
      )
    ).toThrow();
  });
  it("diagnóstico diferencia ordem de propriedades de mudança de conteúdo sem expor valores", () => {
    const a = { rows: [{ name: "FICTICIO", hash: "secret-source", rls: true }] };
    const reordered = { rows: [{ rls: true, hash: "secret-source", name: "FICTICIO" }] };
    expect(summarizeRecoveryInventoryDifference(a, reordered)).toMatchObject({
      rawEqual: false,
      canonicalEqual: true,
      changedPaths: []
    });
    const changed = { rows: [{ name: "FICTICIO", hash: "secret-restored", rls: false }] };
    const diagnostic = summarizeRecoveryInventoryDifference(a, changed);
    expect(diagnostic).toMatchObject({
      rawEqual: false,
      canonicalEqual: false,
      changedPaths: ["inventory.rows.0.hash", "inventory.rows.0.rls"]
    });
    expect(JSON.stringify(diagnostic)).not.toContain("secret-source");
    expect(JSON.stringify(diagnostic)).not.toContain("secret-restored");
  });
  it("deriva destino novo próprio; nunca recebe nome operacional", () => {
    expect(parseRealPilotRecovery(args, environment).restoreDatabase).toBe(
      `alvitra_real_pilot_restore_${"a".repeat(32)}`
    );
    expect(parseRealPilotRecovery(["--verify", ...args.slice(1)], environment).stage).toBe(
      "--verify"
    );
  });
  it.each(Object.keys(environment))("exige confirmação/endereço %s", (key) => {
    expect(() => parseRealPilotRecovery(args, { ...environment, [key]: undefined })).toThrow();
  });
  it.each(
    [
      [],
      [...args, "extra"],
      ["--verify", "--source=postgres", args[2]!],
      ["--prepare", "--source=../private", args[2]!],
      ["--restore", ...args.slice(1)],
      [args[0]!, args[1]!, "--yes"]
    ].map((bad) => ({ bad }))
  )("nega argumentos não previstos $bad", ({ bad }) => {
    expect(() => parseRealPilotRecovery(bad, environment)).toThrow();
  });
  it.each([
    "postgresql://postgres:synthetic-only@remote.invalid:54329/postgres",
    "postgresql://postgres:synthetic-only@127.0.0.1:54329/product",
    "postgresql://postgres:private@127.0.0.1:54329/postgres"
  ])("nega destino %s", (url) => {
    expect(() =>
      parseRealPilotRecovery(args, { ...environment, OBSERVED_EXECUTION_SQL_ADMIN_URL: url })
    ).toThrow();
  });
  const names = [
    "operation_budget_policy",
    "operation_budget_receipts",
    "hosted_call_daily",
    "hosted_call_records",
    "observed_consumption_policy",
    "observed_operation_receipts",
    "operation_consumption_identities"
  ];
  const rows = () => names.map((table) => ({ table, count: 1, sha256: "a".repeat(64) }));
  it("aceita somente fingerprints válidos e evidência não vazia", () => {
    expect(() => assertPopulatedPilotLedgers(rows(), true)).not.toThrow();
    expect(() => assertPopulatedPilotLedgers(rows().slice(0, 4), false)).not.toThrow();
  });
  it.each(names)("não certifica %s vazio/ausente", (name) => {
    const values = rows();
    values.find((r) => r.table === name)!.count = 0;
    expect(() => assertPopulatedPilotLedgers(values, true)).toThrow();
    expect(() =>
      assertPopulatedPilotLedgers(
        rows().filter((r) => r.table !== name),
        true
      )
    ).toThrow();
  });
  it("nega duplicata e hash inválido", () => {
    expect(() => assertPopulatedPilotLedgers([...rows(), rows()[0]!], true)).toThrow();
    const values = rows();
    values[0]!.sha256 = "invalid";
    expect(() => assertPopulatedPilotLedgers(values, true)).toThrow();
  });
  it("SQL e restore ficam no job manual, na branch própria e sem secrets operacionais", () => {
    const workflow = readFileSync(
      new URL("../../.github/workflows/ci.yml", import.meta.url),
      "utf8"
    );
    const job = workflow.slice(workflow.indexOf("  real-pilot-postgres:"));
    expect(job).toContain("github.event_name == 'workflow_dispatch' &&");
    expect(job).toContain("github.ref == 'refs/heads/codex/validacao-e2e-20261208-227ef254' &&");
    expect(job).toContain("inputs.confirmation == 'synthetic-real-pilot-recovery-only'");
    expect(job).toContain("REAL_PILOT_RECOVERY_CONFIRMATION: synthetic-real-pilot-recovery-only");
    expect(job).not.toContain("secrets.");
    expect(job).toContain("--schema=app --strict-names");
    expect(job).toContain("--single-transaction --exit-on-error --no-owner");
    expect(job).not.toMatch(/db:migrate:|render|SUPABASE|NEON|DROP DATABASE|TRUNCATE/);
  });
});
