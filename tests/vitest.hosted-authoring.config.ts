import { defineConfig } from "vitest/config";
export default defineConfig({
  envDir: false,
  cacheDir: `.local/hosted-authoring/cache-${process.pid}`,
  test: {
    include: ["tests/unit/hosted-authoring-*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["apps/api/authoring/hosted-authoring-*.ts"],
      reportsDirectory: `.local/hosted-authoring/coverage-${process.pid}`,
      reporter: ["text", "json-summary"],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
