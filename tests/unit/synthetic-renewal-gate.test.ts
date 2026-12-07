import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const fixture = readFileSync("tests/fixtures/synthetic-window-renewal.sql", "utf8");
const runner = readFileSync("scripts/verify-synthetic-window-renewal-postgres.ts", "utf8");
const workflow = readFileSync(".github/workflows/synthetic-window-renewal.yml", "utf8");

describe("AC-7814 - contrato do ensaio preparado; não executa PostgreSQL", () => {
  it("fixture guarda postgres e usa somente hashes fictícios a/b", () => {
    expect(fixture).toContain("current_database() <> 'postgres'");
    expect(fixture).toContain("prior_policy.revision <> repeat('a',64)");
    expect(fixture).toContain("SET revision = repeat('b',64)");
    expect(fixture).not.toMatch(/[a-f0-9]{64}|[a-f0-9]{8}-[a-f0-9-]{27,}/u);
    expect(fixture.match(/^BEGIN;$/gmu)).toHaveLength(1);
    expect(fixture.match(/^COMMIT;$/gmu)).toHaveLength(1);
  });
  it.each([
    ["scope_daily_cost", 100000000],
    ["global_daily_cost", 100000000],
    ["scope_daily_operations", 1000],
    ["global_daily_operations", 1000],
    ["scope_concurrent", 1],
    ["global_concurrent", 2]
  ] as const)("confere o limite %s antes do UPDATE", (field, value) => {
    const guard = fixture.indexOf(`prior_policy.${field} <> ${value}`);
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(fixture.indexOf("UPDATE app.operation_budget_policy"));
  });
  it("conserva CAS/STRICT e compara todos os campos da linha exceto revision", () => {
    expect(fixture).toContain("WHERE singleton = true FOR UPDATE");
    expect(fixture).toContain("WHERE singleton = true AND revision = prior_policy.revision");
    expect(fixture).toContain("RETURNING * INTO STRICT renewed_policy");
    expect(fixture).toContain("(to_jsonb(prior_policy) - 'revision') IS DISTINCT FROM");
    expect(fixture).toContain("(to_jsonb(renewed_policy) - 'revision')");
  });
  it("runner exige postgres vazio, marcador próprio e major17 antes das fixtures", () => {
    expect(runner).toContain("assert.equal(serverVersion.major, 17)");
    expect(runner).toContain("to_regnamespace('app')");
    expect(runner).toContain("to_regnamespace('renewal_ci')");
    expect(runner).toContain("assert.equal(initial.app, null)");
    expect(runner).toContain("assert.equal(initial.renewal, null)");
    expect(runner).not.toMatch(/DROP SCHEMA|DROP DATABASE|TRUNCATE\s+(?:TABLE\s+)?app\./iu);
    expect(runner).not.toMatch(/DELETE FROM app\.(?:operation_budget_receipts|hosted_call)/u);
  });
  it("matriz preparada cobre cada negativa, rollback de campo extra e ACK perdido", () => {
    for (const name of [
      "wrong_existing_scope_cap",
      "wrong_scope_operations",
      "wrong_global_operations",
      "wrong_scope_concurrency",
      "wrong_global_concurrency",
      "missing_policy",
      "unexpected_other_field_rolls_back_everything",
      "failure_after_update_rolls_back_everything",
      "lost_acknowledgement_retry_does_not_apply_twice"
    ])
      expect(runner).toContain(`"${name}"`);
    for (const part of ["receipts", "control", "daily", "calls"])
      expect(runner).toContain(`'${part}'`);
    expect(runner).toContain("assert.deepEqual(after, before)");
    expect(runner).toContain("assert.deepEqual(after, expected)");
  });
  it.each(["args", "ci", "actions", "confirmation", "remote", "database", "password"])(
    "a guarda inicial nega %s sem executar runner ou I/O",
    (kind) => {
      const prefix = runner.slice(
        runner.indexOf("  assert.deepEqual(process.argv.slice(2)"),
        runner.indexOf("  const runId =")
      );
      expect(prefix).toContain("SYNTHETIC_WINDOW_RENEWAL_ADMIN_URL");
      const admin = "postgresql://postgres:synthetic-only@127.0.0.1:5432/postgres";
      const processFixture = {
        argv: ["node", "fixture", "--confirm-synthetic-ci"],
        env: {
          CI: "true",
          GITHUB_ACTIONS: "true",
          SYNTHETIC_WINDOW_RENEWAL_CONFIRMATION: "synthetic-ci-only",
          SYNTHETIC_WINDOW_RENEWAL_ADMIN_URL: admin
        }
      };
      if (kind === "args") processFixture.argv.push("extra");
      if (kind === "ci") processFixture.env.CI = "false";
      if (kind === "actions") processFixture.env.GITHUB_ACTIONS = "false";
      if (kind === "confirmation")
        processFixture.env.SYNTHETIC_WINDOW_RENEWAL_CONFIRMATION = "other";
      if (kind === "remote")
        processFixture.env.SYNTHETIC_WINDOW_RENEWAL_ADMIN_URL = admin.replace(
          "127.0.0.1",
          "example.invalid"
        );
      if (kind === "database")
        processFixture.env.SYNTHETIC_WINDOW_RENEWAL_ADMIN_URL = admin.replace(
          /\/postgres$/u,
          "/existing"
        );
      if (kind === "password")
        processFixture.env.SYNTHETIC_WINDOW_RENEWAL_ADMIN_URL = admin.replace(
          "synthetic-only",
          "other"
        );
      const guarded = new Function("assert", "process", "confirmation", "allowedAdmin", prefix);
      expect(() => guarded(assert, processFixture, "synthetic-ci-only", admin)).toThrow();
    }
  );
  it("aceita apenas o prefixo puro de um processo CI fictício válido", () => {
    const prefix = runner.slice(
      runner.indexOf("  assert.deepEqual(process.argv.slice(2)"),
      runner.indexOf("  const runId =")
    );
    const admin = "postgresql://postgres:synthetic-only@127.0.0.1:5432/postgres";
    const guarded = new Function("assert", "process", "confirmation", "allowedAdmin", prefix);
    expect(() =>
      guarded(
        assert,
        {
          argv: ["node", "fixture", "--confirm-synthetic-ci"],
          env: {
            CI: "true",
            GITHUB_ACTIONS: "true",
            SYNTHETIC_WINDOW_RENEWAL_CONFIRMATION: "synthetic-ci-only",
            SYNTHETIC_WINDOW_RENEWAL_ADMIN_URL: admin
          }
        },
        "synthetic-ci-only",
        admin
      )
    ).not.toThrow();
  });
  it("workflow mantém serviço17, permissões de leitura e nenhum secret/banco externo", () => {
    expect(workflow).toContain("image: pgvector/pgvector:pg17");
    expect(workflow).toContain("persist-credentials: false");
    expect(workflow).toContain("contents: read");
    expect(workflow).not.toMatch(/pull_request_target:|\n {2}push:|secrets\./u);
    expect(workflow).toContain("tests/unit/synthetic-renewal-gate.test.ts");
  });
  it.each([
    ["pull_request", true, "", true],
    ["pull_request", false, "", false],
    ["workflow_dispatch", true, "synthetic-ci-only", true],
    ["workflow_dispatch", true, "other", false],
    ["push", true, "synthetic-ci-only", false]
  ] as const)("job %s, head próprio=%s, confirmação=%s", (event, same, confirmation, expected) => {
    const expression = workflow.match(/ {4}if: >-\n([\s\S]*?) {4}runs-on:/u)![1]!;
    const guard = new Function("github", "inputs", `return (${expression.trim()});`);
    const github = {
      event_name: event,
      repository: "fictitious/repo",
      event: {
        pull_request: { head: { repo: { full_name: same ? "fictitious/repo" : "other/repo" } } }
      }
    };
    expect(Boolean(guard(github, { confirmation }))).toBe(expected);
  });
});
