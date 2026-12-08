import { defineConfig } from "vitest/config";
export default defineConfig({
  envDir: false,
  test: {
    include: [
      "tests/unit/real-pilot-*.test.ts",
      "tests/e2e/real-pilot-*.e2e.test.ts",
      "tests/unit/hosted-authoring-model.test.ts",
      "tests/unit/support-chat.test.ts",
      "tests/unit/hosted-document-processing.test.ts"
    ],
    setupFiles: ["tests/real-pilot-no-network.ts"],
    maxWorkers: 1,
    fileParallelism: false,
    coverage: { enabled: false }
  }
});
