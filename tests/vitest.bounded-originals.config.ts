import { defineConfig } from "vitest/config";

export default defineConfig({
  envDir: false,
  cacheDir: `.local/bounded-originals/${process.pid}/cache`,
  test: {
    include: [
      "tests/unit/bounded-private-pdf.test.ts",
      "tests/unit/resumable-page-ocr.test.ts",
      "tests/unit/extract-pdf-text.test.ts"
    ],
    fileParallelism: false,
    maxWorkers: 1,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      reportsDirectory: `.local/bounded-originals/${process.pid}/coverage`,
      include: [
        "apps/api/documents/bounded-private-pdf.ts",
        "apps/api/documents/resumable-page-ocr.ts",
        "apps/api/documents/extract-pdf-text.ts"
      ],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
