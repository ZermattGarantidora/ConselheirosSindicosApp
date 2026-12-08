import { defineConfig } from "vitest/config";
import base from "../vitest.config.js";
export default defineConfig({
  ...base,
  envDir: false,
  test: {
    ...base.test,
    setupFiles: ["tests/real-pilot-no-network.ts"],
    maxWorkers: 2,
    fileParallelism: false
  }
});
