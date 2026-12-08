import { defineConfig } from "vitest/config";

export default defineConfig({
  envDir: false,
  test: {
    include: [
      "tests/unit/observed-execution.test.ts",
      "tests/unit/observed-execution-rehearsal-mode.test.ts",
      "tests/unit/observed-execution-rehearsal-runner.test.ts"
    ],
    maxWorkers: 1,
    fileParallelism: false,
    coverage: { enabled: false }
  }
});
