import { defineConfig } from "vitest/config";
export default defineConfig({
  envDir: false,
  test: {
    maxWorkers: 1,
    include: [
      "tests/unit/word-pdf-preview.test.ts",
      "tests/unit/libreoffice-word-pdf.test.ts",
      "tests/unit/docx-reading.test.ts",
      "tests/unit/legal-copy-viewer.test.ts",
      "tests/e2e/word-pdf-preview.e2e.test.ts"
    ],
    coverage: {
      provider: "v8",
      include: [
        "apps/api/documents/word-pdf-preview.ts",
        "apps/api/documents/libreoffice-word-pdf.ts"
      ],
      reportsDirectory: ".local/document-preview-coverage",
      reporter: ["text", "json-summary"],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
    }
  }
});
