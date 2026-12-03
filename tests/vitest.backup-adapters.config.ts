import { defineConfig } from "vitest/config";
export default defineConfig({
  envDir: false,
  cacheDir: `.local/backup-adapters/cache-${process.pid}`,
  test: {
    maxWorkers: 1,
    include: ["tests/unit/operational-backup-adapters.test.ts"],
    coverage: {
      provider: "v8",
      include: [
        "apps/api/operations/operational-backup-adapters.ts",
        "apps/api/operations/backup-capacity.ts"
      ],
      reportsDirectory: `.local/backup-adapters/coverage-${process.pid}`,
      reporter: ["text", "json-summary"],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
