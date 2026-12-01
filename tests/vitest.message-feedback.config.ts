import { defineConfig } from "vitest/config";
export default defineConfig({
  envDir: false,
  cacheDir: `.local/message-feedback/vite-cache-${process.pid}`,
  test: {
    include: [
      "tests/unit/message-feedback.test.ts",
      "tests/unit/postgres-message-feedback.test.ts",
      "tests/unit/conversation-store.test.ts",
      "tests/unit/conversation-timeline.test.ts",
      "tests/unit/document-improvements.test.ts",
      "tests/unit/chat-turn-ui.test.ts",
      "tests/e2e/message-feedback.e2e.test.ts",
      "tests/e2e/feedback-audit.e2e.test.ts"
    ],
    coverage: { enabled: false }
  }
});
