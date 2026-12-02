import { defineConfig } from "vitest/config";
export default defineConfig({
  envDir: false,
  cacheDir: `.local/web-research/vite-cache-${process.pid}`,
  test: {
    include: [
      "tests/unit/openai-web-research.test.ts",
      "tests/unit/demo-web-research.test.ts",
      "tests/unit/public-service-research.test.ts",
      "tests/unit/prompt-catalog.test.ts",
      "tests/unit/question-response.test.ts",
      "tests/unit/persistent-startup.test.ts",
      "tests/e2e/openai-web-research.e2e.test.ts"
    ],
    coverage: {
      provider: "v8",
      include: [
        "apps/api/answers/openai-web-research.ts",
        "apps/api/answers/public-service-research.ts"
      ],
      reporter: ["text", "json-summary"],
      reportsDirectory: `.local/web-research/coverage-${process.pid}`,
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
