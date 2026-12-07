import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseObservedExecutionRehearsal } from "../../scripts/observed-execution-rehearsal-mode.js";

const workflow = readFileSync(".github/workflows/observed-execution.yml", "utf8");
describe("AC-8702/8703 — workflow PostgreSQL 17 preparado, sem executar SQL", () => {
  it.each([
    { event: "pull_request", own: true, confirmation: "", allowed: true },
    { event: "pull_request", own: false, confirmation: "", allowed: false },
    {
      event: "workflow_dispatch",
      own: true,
      confirmation: "synthetic-execution-binding-only",
      allowed: true
    },
    { event: "workflow_dispatch", own: true, confirmation: "synthetic-only", allowed: false },
    { event: "workflow_dispatch", own: true, confirmation: "", allowed: false },
    { event: "push", own: true, confirmation: "synthetic-execution-binding-only", allowed: false },
    {
      event: "pull_request_target",
      own: true,
      confirmation: "synthetic-execution-binding-only",
      allowed: false
    },
    {
      event: "schedule",
      own: true,
      confirmation: "synthetic-execution-binding-only",
      allowed: false
    }
  ])("evento $event, head próprio=$own, confirmação=$confirmation", (scenario) => {
    const expression = workflow.match(/ {4}if: >-\n([\s\S]*?) {4}runs-on:/u)?.[1];
    expect(expression).toBeTruthy();
    const guard = new Function("github", "inputs", `return (${expression!.trim()});`);
    expect(
      Boolean(
        guard(
          {
            event_name: scenario.event,
            repository: "synthetic/repo",
            event: {
              pull_request: {
                head: { repo: { full_name: scenario.own ? "synthetic/repo" : "synthetic/fork" } }
              }
            }
          },
          { confirmation: scenario.confirmation }
        )
      )
    ).toBe(scenario.allowed);
  });

  it("URL e senha pública do serviço atravessam o guarda real sem conexão", () => {
    const url = workflow.match(/OBSERVED_EXECUTION_SQL_ADMIN_URL: (\S+)/u)?.[1];
    const confirmation = workflow.match(/OBSERVED_EXECUTION_SQL_CONFIRMATION: (\S+)/u)?.[1];
    const password = workflow.match(/POSTGRES_PASSWORD: (\S+)/u)?.[1];
    expect(url).toBeDefined();
    expect(new URL(url!).password).toBe(password);
    expect(
      parseObservedExecutionRehearsal(["--confirm-synthetic-local"], {
        OBSERVED_EXECUTION_SQL_ADMIN_URL: url,
        OBSERVED_EXECUTION_SQL_CONFIRMATION: confirmation
      }).adminUrl.hostname
    ).toBe("127.0.0.1");
  });

  it("CI nega triggers privilegiados/secrets e usa dependências congeladas", () => {
    expect(workflow).toContain("branches: [main]");
    expect(workflow).toContain("contents: read");
    expect(workflow).toContain("persist-credentials: false");
    expect(workflow).toContain("pnpm install --frozen-lockfile");
    expect(workflow).toContain("image: pgvector/pgvector:pg17");
    expect(workflow).not.toMatch(
      /secrets\.|pull_request_target:|\n {2}push:|schedule:|DATABASE_URL|dotenv|--env-file/u
    );
  });

  it("runner/argumento são explícitos, sem migrador operacional ou 051", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts["test:pilot:execution:observe:postgres"]).toBe(
      "node scripts/run-tsx.mjs scripts/verify-observed-execution-postgres.ts"
    );
    expect(workflow).toContain(
      "run: pnpm run test:pilot:execution:observe:postgres --confirm-synthetic-local"
    );
    expect(workflow).toContain("scripts/verify-observed-execution-postgres.ts");
    expect(workflow).toContain(
      "infrastructure/database/prepared/053_observed_execution_binding.sql"
    );
    expect(workflow).not.toMatch(/pnpm run db:|\bpsql\b|051_controlled|CREATE DATABASE/u);
  });

  it("upload permite só recibo agregado sintético", () => {
    expect(workflow).toContain("path: .local/observed-execution/postgres-*/result.json");
    expect(workflow).toContain("if-no-files-found: error");
    const upload = workflow.slice(workflow.indexOf("name: Upload aggregate"));
    expect(upload).not.toMatch(/migrations\/|\.env|dump|archive|postgresql:\/\//u);
  });
});
