import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { localRecoveryConnection } from "../../scripts/pilot-recovery.js";
import { syntheticMaintenanceConnection } from "../../apps/api/security/synthetic-data-controls.js";

const workflow = readFileSync(".github/workflows/pilot-operations.yml", "utf8");

describe("AC-7025 - recuperação PostgreSQL17 preparada; sem executar banco ou instalação", () => {
  it("credenciais públicas do workflow atravessam os dois guardas reais sem conexão", () => {
    const raw = workflow.match(/PILOT_RECOVERY_ADMIN_URL: (\S+)/u)?.[1];
    expect(raw).toBeDefined();
    const url = new URL(raw!);
    const servicePassword = workflow.match(/POSTGRES_PASSWORD: (\S+)/u)?.[1];
    const psqlPassword = workflow.match(/PGPASSWORD: (\S+)/u)?.[1];
    expect(url.password).toBe(servicePassword);
    expect(url.password).toBe(psqlPassword);
    url.pathname = `/alvitra_ops_source_${"a".repeat(32)}`;
    expect(localRecoveryConnection(url.toString(), "source", "synthetic-local-only")).toEqual(url);
    expect(syntheticMaintenanceConnection(url.toString(), "synthetic-local-only")).toEqual(url);
    const previousMismatch = new URL(url);
    previousMismatch.password = "synthetic-local-only";
    expect(() =>
      syntheticMaintenanceConnection(previousMismatch.toString(), "synthetic-local-only")
    ).toThrow();
  });
  it.each([
    ["pull_request", true, "", true],
    ["pull_request", false, "", false],
    ["workflow_dispatch", true, "synthetic-ci-only", true],
    ["workflow_dispatch", true, "other", false],
    ["push", true, "synthetic-ci-only", false]
  ] as const)("job %s, head próprio=%s, confirmação=%s", (event, same, confirmation, expected) => {
    const expression = workflow.match(/ {4}if: >-\n([\s\S]*?) {4}runs-on:/u)?.[1];
    expect(expression).toBeDefined();
    const guard = new Function("github", "inputs", `return (${expression!.trim()});`);
    expect(
      Boolean(
        guard(
          {
            event_name: event,
            repository: "synthetic/repo",
            event: {
              pull_request: {
                head: { repo: { full_name: same ? "synthetic/repo" : "other/repo" } }
              }
            }
          },
          { confirmation }
        )
      )
    ).toBe(expected);
  });
  it("servidor e ferramentas17 são verificados antes da restauração", () => {
    expect(workflow).toContain("image: pgvector/pgvector:pg17");
    expect(workflow).toContain("postgresql-client-17");
    expect(workflow).toContain("/usr/lib/postgresql/17/bin");
    expect(workflow).toContain("current_setting('server_version_num')::int / 10000");
    expect(workflow).toContain('test "$server_major" = 17');
    expect(workflow).toContain('[[ "$dump_version" == "pg_dump (PostgreSQL) 17."* ]]');
    expect(workflow).toContain('[[ "$restore_version" == "pg_restore (PostgreSQL) 17."* ]]');
    expect(workflow.indexOf('test "$server_major" = 17')).toBeLessThan(
      workflow.indexOf("run: node scripts/run-tsx.mjs scripts/verify-pilot-recovery.ts")
    );
    expect(workflow).not.toMatch(/pg16|postgresql-client-16/u);
  });
  it("pacote cliente vem do repositório oficial assinado com fingerprint conferido", () => {
    expect(workflow).toContain("https://www.postgresql.org/media/keys/ACCC4CF8.asc");
    expect(workflow).toContain("B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8");
    expect(workflow).toContain(
      "Signed-By: /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc"
    );
    expect(workflow).toContain("--no-install-recommends postgresql-client-17");
    expect(workflow).not.toMatch(/apt-get install[^\n]*\spostgresql-17(?:\s|$)/u);
  });
  it("job não usa secrets, push privilegiado, cron ou fallback de conexão", () => {
    expect(workflow).toContain("pull_request:");
    expect(workflow).toContain("branches: [main]");
    expect(workflow).toContain("tests/unit/pilot-recovery-workflow.test.ts");
    expect(workflow).toContain("contents: read");
    expect(workflow).toContain("persist-credentials: false");
    expect(workflow).toContain(
      "PILOT_RECOVERY_ADMIN_URL: postgresql://postgres:synthetic-only@127.0.0.1:5432/postgres"
    );
    expect(workflow).not.toMatch(
      /secrets\.|pull_request_target:|\n {2}push:|schedule:|DATABASE_URL|--env-file/u
    );
  });
  it("preserva runner e confirmação existentes e exporta somente resultado agregado", () => {
    expect(workflow).toContain("PILOT_RECOVERY_CONFIRMATION: synthetic-local-only");
    expect(workflow).toContain("run: node scripts/run-tsx.mjs scripts/verify-pilot-recovery.ts");
    expect(workflow).toContain(
      "pnpm exec vitest run --config infrastructure/pilot/vitest.operations.config.ts --coverage"
    );
    expect(workflow).toContain("path: .local/pilot-operations/*/result.json");
    const upload = workflow.slice(workflow.indexOf("name: Upload aggregate"));
    expect(upload).not.toMatch(/backup|dump|archive|\.env|key|postgresql:\/\//u);
  });
});
