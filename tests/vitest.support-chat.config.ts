import { defineConfig } from "vitest/config";
export default defineConfig({
  envDir: false,
  cacheDir: `.local/support-chat/cache-${process.pid}`,
  test: {
    include: [
      "tests/unit/support-chat.test.ts",
      "tests/unit/support-chat-guard.test.ts",
      "tests/unit/postgres-support-chat.test.ts",
      "tests/e2e/support-chat.e2e.test.ts"
    ],
    coverage: {
      provider: "v8",
      include: ["apps/api/support/**/*.ts", "apps/api/app/support-chat-routes.ts"],
      reportsDirectory: `.local/support-chat/coverage-${process.pid}`,
      reporter: ["text", "json-summary"],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
