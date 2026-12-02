import { defineConfig } from "vitest/config";
export default defineConfig({
  envDir: false,
  cacheDir: `.local/backup-archive/cache-${process.pid}`,
  test: {
    include: ["tests/unit/backup-archive.test.ts", "tests/unit/backup-freshness.test.ts"],
    coverage: {
      provider: "v8",
      include: ["apps/api/operations/backup-archive.ts", "apps/api/operations/backup-freshness.ts"],
      reportsDirectory: `.local/backup-archive/coverage-${process.pid}`,
      reporter: ["text", "json-summary"],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
