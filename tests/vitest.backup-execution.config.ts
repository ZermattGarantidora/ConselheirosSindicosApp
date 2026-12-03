import { defineConfig } from "vitest/config";
export default defineConfig({
  envDir: false,
  cacheDir: `.local/backup-execution/cache-${process.pid}`,
  test: {
    maxWorkers: 1,
    include: [
      "tests/unit/backup-execution.test.ts",
      "tests/unit/backup-archive.test.ts",
      "tests/unit/backup-freshness.test.ts"
    ],
    coverage: {
      provider: "v8",
      include: [
        "apps/api/operations/backup-execution.ts",
        "apps/api/operations/backup-archive.ts",
        "apps/api/operations/backup-freshness.ts",
        "scripts/pilot-backup-preparation.ts"
      ],
      reportsDirectory: `.local/backup-execution/coverage-${process.pid}`,
      reporter: ["text", "json-summary"],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
