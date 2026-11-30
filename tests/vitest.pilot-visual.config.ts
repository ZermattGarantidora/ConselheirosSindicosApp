import { defineConfig } from "vitest/config";
const directory = `.local/pilot-visual/${Date.now()}-${process.pid}`;
export default defineConfig({
  envDir: false,
  cacheDir: `${directory}/cache`,
  test: {
    include: [
      "tests/unit/visual-ledger-guard.test.ts",
      "tests/unit/hosted-brl-ledger.test.ts",
      "tests/unit/hosted-brl-budget-integration.test.ts",
      "tests/unit/hosted-call-ledger.test.ts",
      "tests/unit/postgres-hosted-call-ledger.test.ts",
      "tests/unit/hosted-budget-integration.test.ts",
      "tests/unit/hosted-document-execution.test.ts",
      "tests/unit/hosted-document-processing.test.ts",
      "tests/unit/photo-document-ocr.test.ts"
    ],
    reporters: ["default", "json", "junit"],
    outputFile: { json: `${directory}/results.json`, junit: `${directory}/junit.xml` },
    coverage: {
      provider: "v8",
      reportsDirectory: `${directory}/coverage`,
      reporter: ["text", "json-summary"],
      include: [
        "apps/api/documents/hosted-call-ledger.ts",
        "apps/api/documents/postgres-hosted-call-ledger.ts",
        "apps/api/documents/hosted-document-processing.ts",
        "apps/api/security/hosted-operation-budget.ts"
      ],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
