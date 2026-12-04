import { defineConfig } from "vitest/config";

export default defineConfig({
  envDir: false,
  cacheDir: `.local/observed-consumption/cache-${process.pid}`,
  test: {
    include: [
      "tests/unit/observed-consumption.test.ts",
      "tests/unit/postgres-observed-consumption.test.ts",
      "tests/unit/operation-budget.test.ts",
      "tests/unit/hosted-call-ledger.test.ts",
      "tests/unit/postgres-hosted-call-ledger.test.ts",
      "tests/unit/hosted-brl-ledger.test.ts",
      "tests/unit/hosted-brl-budget-integration.test.ts",
      "tests/unit/hosted-document-parent-budget.test.ts",
      "tests/unit/persistent-execution.test.ts",
      "tests/unit/persistent-startup.test.ts"
    ],
    maxWorkers: 1,
    fileParallelism: false,
    coverage: {
      provider: "v8",
      enabled: true,
      include: [
        "apps/api/security/observed-consumption*.ts",
        "apps/api/security/observed-operation-budget.ts",
        "apps/api/documents/observed-hosted-call-ledger.ts",
        "apps/api/security/postgres-observed*.ts",
        "apps/api/documents/postgres-observed-hosted-call-ledger.ts"
      ],
      reportsDirectory: `.local/observed-consumption/coverage-${process.pid}`,
      reporter: ["text", "json", "json-summary", "lcov"],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
