import { defineConfig } from "vitest/config";
export default defineConfig({
  envDir: false,
  cacheDir: `.local/synthetic-window-renewal/cache-${process.pid}`,
  test: {
    maxWorkers: 1,
    fileParallelism: false,
    include: [
      "tests/unit/synthetic-renewal-gate.test.ts",
      "tests/unit/hosted-call-ledger.test.ts",
      "tests/unit/hosted-document-execution.test.ts",
      "tests/unit/hosted-document-parent-budget.test.ts",
      "tests/unit/hosted-brl-budget-integration.test.ts"
    ],
    coverage: {
      enabled: true,
      provider: "v8",
      include: ["apps/api/documents/hosted-document-execution.ts"],
      reportsDirectory: `.local/synthetic-window-renewal/coverage-${process.pid}`,
      reporter: ["text", "json-summary", "lcov"],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
