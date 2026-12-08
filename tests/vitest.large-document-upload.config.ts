import { defineConfig } from "vitest/config";

export default defineConfig({
  envDir: false,
  cacheDir: `.local/large-document-upload/${process.pid}/cache`,
  test: {
    include: [
      "tests/unit/large-document-upload-*.test.ts",
      "tests/unit/chat-document-upload-ui.test.ts",
      "tests/unit/document-upload-batch.test.ts",
      "tests/unit/web-document-upload.test.ts",
      "tests/unit/upload-document.test.ts",
      "tests/unit/bounded-private-pdf.test.ts",
      "tests/unit/resumable-page-ocr.test.ts",
      "tests/unit/extract-pdf-text.test.ts"
    ],
    fileParallelism: false,
    maxWorkers: 1,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      reportsDirectory: `.local/large-document-upload/${process.pid}/coverage`,
      include: [
        "apps/api/documents/large-document-upload.ts",
        "apps/api/documents/large-document-startup.ts",
        "apps/api/documents/postgres-large-original-policy.ts",
        "apps/api/documents/upload-document.ts",
        "apps/api/documents/bounded-private-pdf.ts",
        "apps/api/documents/resumable-page-ocr.ts",
        "apps/api/documents/extract-pdf-text.ts",
        "apps/shared/large-document-upload.ts",
        "apps/web/large-document-upload.ts",
        "apps/web/document-upload-batch.ts",
        "apps/web/document-upload-request.ts"
      ],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
