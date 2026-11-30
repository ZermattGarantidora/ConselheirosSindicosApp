import { createHostedDocumentProcessingAdapters } from "./hosted-document-processing.js";

/** Explicit injection only; environment keys and legacy flags never activate this factory. */
export function createHostedGeminiDocumentProcessingAdapters(
  options: Omit<
    NonNullable<Parameters<typeof createHostedDocumentProcessingAdapters>[0]>,
    "provider" | "photoMode" | "syntheticContractOnly" | "imageModel"
  > = {}
) {
  return createHostedDocumentProcessingAdapters({
    ...options,
    provider: "gemini",
    photoMode: "document",
    syntheticContractOnly: false
  });
}
