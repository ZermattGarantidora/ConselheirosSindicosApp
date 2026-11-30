import { createOcrInstructions, parsePages } from "./openai-ocr.js";
import { unavailableOcrAdapter, type OcrAdapter, type OcrResult } from "./ocr-quality.js";
import { assertDocumentContent } from "./upload-document.js";

export function geminiDocumentDestination(
  model: string
): `https://generativelanguage.googleapis.com/v1beta/models/${string}:generateContent` {
  if (!/^[a-z0-9][a-z0-9.-]{0,99}$/u.test(model)) throw new Error("Modelo documental inválido.");
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

async function boundedJson(response: Response): Promise<unknown> {
  if (!response.body) throw new Error("Resposta ausente.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 1_000_000) throw new Error("Resposta excedente.");
      chunks.push(part.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** Transport only: callers must compose the durable ledger and exact transfer authorization. */
export function createGeminiOcrAdapter(
  options: Readonly<{ apiKey: string; model: string; fetch?: typeof globalThis.fetch }>
): OcrAdapter {
  if (!options.apiKey.trim() || !options.model.trim()) return unavailableOcrAdapter;
  const destination = geminiDocumentDestination(options.model);
  const transport = options.fetch ?? globalThis.fetch;
  return Object.freeze({
    async recognize(input: Parameters<OcrAdapter["recognize"]>[0]): Promise<OcrResult> {
      try {
        const count = input.expectedPageCount;
        if (count === undefined || !Number.isInteger(count) || count < 1 || count > 10)
          throw new Error();
        assertDocumentContent(input.content, "application/pdf");
        if (input.content.length > 25 * 1024 * 1024) throw new Error();
        const signal = AbortSignal.any([
          AbortSignal.timeout(60_000),
          ...(input.signal ? [input.signal] : [])
        ]);
        signal.throwIfAborted();
        const response = await transport(destination, {
          method: "POST",
          redirect: "error",
          signal,
          headers: { "content-type": "application/json", "x-goog-api-key": options.apiKey },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { text: createOcrInstructions() },
                  {
                    inlineData: {
                      mimeType: "application/pdf",
                      data: input.content.toString("base64")
                    }
                  }
                ]
              }
            ],
            generationConfig: {
              candidateCount: 1,
              maxOutputTokens: 16_000,
              responseMimeType: "application/json",
              responseJsonSchema: {
                type: "object",
                additionalProperties: false,
                required: ["pages"],
                properties: {
                  pages: {
                    type: "array",
                    minItems: count,
                    maxItems: count,
                    items: {
                      type: "object",
                      additionalProperties: false,
                      required: ["pageIndex", "extractedText", "qualityScore"],
                      properties: {
                        pageIndex: { type: "integer", minimum: 0, maximum: count - 1 },
                        extractedText: { type: "string" },
                        qualityScore: { type: "number", minimum: 0, maximum: 1 }
                      }
                    }
                  }
                }
              }
            }
          })
        });
        if (!response.ok || response.redirected) throw new Error();
        const body = (await boundedJson(response)) as {
          promptFeedback?: { blockReason?: string };
          candidates?: Array<{
            finishReason?: string;
            content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          }>;
        };
        if (
          !body ||
          body.promptFeedback?.blockReason ||
          !Array.isArray(body.candidates) ||
          body.candidates.length !== 1
        )
          throw new Error();
        const candidate = body.candidates[0]!;
        const parts = candidate.content?.parts;
        if (
          candidate.finishReason !== "STOP" ||
          !Array.isArray(parts) ||
          parts.length === 0 ||
          parts.some((p) => typeof p?.text !== "string" || p.thought === true)
        )
          throw new Error();
        const pages = parsePages(parts.map((p) => p.text).join(""));
        if (
          !pages ||
          pages.length !== count ||
          pages.some((p, i) => p.pageIndex !== i) ||
          pages.reduce((n, p) => n + p.extractedText.length, 0) > 120_000
        )
          throw new Error();
        signal.throwIfAborted();
        return Object.freeze({ status: "completed", pages });
      } catch {
        return Object.freeze({ status: "unavailable", reason: "failed" });
      }
    }
  });
}
