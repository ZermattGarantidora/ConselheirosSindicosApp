import { describe, expect, it } from "vitest";
import { largePolicyPostgresTestConfiguration } from "../../scripts/large-policy-postgres-guard.js";
const valid = () => ({
  CI: "true",
  GITHUB_ACTIONS: "true",
  LARGE_ORIGINALS_SQL_CONFIRMATION: "synthetic-ci-only",
  PGHOST: "127.0.0.1",
  PGPORT: "5432",
  PGUSER: "postgres",
  PGPASSWORD: "synthetic-local-only",
  PGDATABASE: "alvitra_large_synthetic_ci"
});
describe("AC-8628 — guarda do PostgreSQL efêmero, sem conexão", () => {
  it("admite somente configuração fixa do serviço confirmado", () => {
    expect(largePolicyPostgresTestConfiguration(["--confirm-synthetic-ci"], valid())).toMatchObject(
      { host: "127.0.0.1", database: "alvitra_large_synthetic_ci", port: 5432 }
    );
  });
  it.each(Object.keys(valid()))("nega %s diferente", (key) => {
    expect(() =>
      largePolicyPostgresTestConfiguration(["--confirm-synthetic-ci"], {
        ...valid(),
        [key]: "other"
      })
    ).toThrow();
  });
  it.each([[], ["other"], ["--confirm-synthetic-ci", "extra"]])("nega argumentos %j", (...args) => {
    expect(() => largePolicyPostgresTestConfiguration(args as string[], valid())).toThrow();
  });
  it.each([
    "DATABASE_URL",
    "DATABASE_ADMIN_URL",
    "NEON_INTEGRATION_DATABASE_URL",
    "SUPABASE_INTEGRATION_DATABASE_URL"
  ])("nega credencial alheia %s", (key) => {
    expect(() =>
      largePolicyPostgresTestConfiguration(["--confirm-synthetic-ci"], {
        ...valid(),
        [key]: "postgresql://synthetic.invalid"
      })
    ).toThrow();
  });
});
