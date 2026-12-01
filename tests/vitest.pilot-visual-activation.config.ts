import { defineConfig } from "vitest/config";
const directory = `.local/pilot-visual-activation/${Date.now()}-${process.pid}`;
export default defineConfig({
  envDir: false,
  cacheDir: `${directory}/cache`,
  test: {
    include: [
      "tests/unit/hosted-document-policy.test.ts",
      "tests/unit/hosted-document-parent-budget.test.ts",
      "tests/unit/postgres-hosted-document-authorization.test.ts",
      "tests/unit/hosted-document-activation-startup.test.ts",
      "tests/unit/hosted-document-worker.test.ts",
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
        "apps/api/security/hosted-document-policy.ts",
        "apps/api/security/postgres-hosted-document-authorization.ts",
        "apps/api/worker/hosted-document-worker.ts",
        "apps/api/security/hosted-operation-budget.ts",
        "apps/api/documents/hosted-document-processing.ts"
      ],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
