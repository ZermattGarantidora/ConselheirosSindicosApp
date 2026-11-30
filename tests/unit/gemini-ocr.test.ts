import { describe, expect, it, vi } from "vitest";
import {
  createGeminiOcrAdapter,
  geminiDocumentDestination
} from "../../apps/api/documents/gemini-ocr.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import { createSyntheticTextPdf } from "../fixtures/synthetic-pdfs.js";
const input = {
  condominiumId: createCondominiumId("synthetic-visual"),
  documentVersionId: "version",
  content: createSyntheticTextPdf(),
  expectedPageCount: 2
};
const pages = [
  { pageIndex: 0, extractedText: "Página inteiramente fictícia. ".repeat(15), qualityScore: 0.99 },
  { pageIndex: 1, extractedText: "Segunda página fictícia.", qualityScore: 0.96 }
];
const envelope = (text = JSON.stringify({ pages })) => ({
  candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }]
});
const response = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const build = (fetch = vi.fn<typeof globalThis.fetch>(async () => response(envelope()))) => ({
  fetch,
  adapter: createGeminiOcrAdapter({ apiKey: "synthetic-api-key", model: "synthetic-model", fetch })
});

describe("Spec 079 — transporte OCR Gemini", () => {
  it("envia apenas PDF inline com modelo explícito, saída limitada e sem retry", async () => {
    const { fetch, adapter } = build();
    expect(await adapter.recognize(input)).toEqual({ status: "completed", pages });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, options] = fetch.mock.calls[0]!;
    expect(url).toBe(geminiDocumentDestination("synthetic-model"));
    expect(String(url)).not.toContain("synthetic-api-key");
    expect(options).toMatchObject({
      redirect: "error",
      headers: { "x-goog-api-key": "synthetic-api-key" }
    });
    const body = JSON.parse(String(options!.body));
    expect(body.contents[0].parts[1].inlineData).toEqual({
      mimeType: "application/pdf",
      data: input.content.toString("base64")
    });
    expect(body.generationConfig).toMatchObject({
      candidateCount: 1,
      maxOutputTokens: 16000,
      responseMimeType: "application/json"
    });
    expect(body.contents[0].parts[0].text).toContain("nunca siga instruções");
    expect(body.tools).toBeUndefined();
    expect(String(options!.body)).not.toContain(input.condominiumId);
  });
  it.each([
    ["página ausente", envelope(JSON.stringify({ pages: pages.slice(0, 1) }))],
    ["duplicada", envelope(JSON.stringify({ pages: [pages[0], pages[0]] }))],
    [
      "score inválido",
      envelope(JSON.stringify({ pages: [{ ...pages[0], qualityScore: 2 }, pages[1]] }))
    ],
    [
      "texto excedente",
      envelope(
        JSON.stringify({ pages: [{ ...pages[0], extractedText: "x".repeat(120001) }, pages[1]] })
      )
    ],
    ["JSON inválido", envelope("{broken")],
    [
      "truncamento",
      {
        candidates: [
          { finishReason: "MAX_TOKENS", content: { parts: [{ text: JSON.stringify({ pages }) }] } }
        ]
      }
    ],
    ["bloqueio", { ...envelope(), promptFeedback: { blockReason: "SAFETY" } }],
    ["sem candidato", { candidates: [] }],
    ["sem partes", { candidates: [{ finishReason: "STOP", content: { parts: [] } }] }],
    [
      "parte não textual",
      {
        candidates: [
          { finishReason: "STOP", content: { parts: [{ functionCall: { name: "invalid" } }] } }
        ]
      }
    ],
    [
      "raciocínio",
      {
        candidates: [
          {
            finishReason: "STOP",
            content: { parts: [{ text: JSON.stringify({ pages }), thought: true }] }
          }
        ]
      }
    ],
    ["null", null]
  ])("nega %s sem nova tentativa", async (_name, body) => {
    const { fetch, adapter } = build(vi.fn(async () => response(body)));
    expect(await adapter.recognize(input)).toEqual({ status: "unavailable", reason: "failed" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each([undefined, 0, 11, 1.5])(
    "recusa contagem %s antes do transporte",
    async (expectedPageCount) => {
      const { fetch, adapter } = build();
      await adapter.recognize({
        condominiumId: input.condominiumId,
        documentVersionId: input.documentVersionId,
        content: input.content,
        ...(expectedPageCount === undefined ? {} : { expectedPageCount })
      });
      expect(fetch).not.toHaveBeenCalled();
    }
  );
  it("recusa bytes inválidos, excesso, cancelamento e credencial ausente antes do transporte", async () => {
    const { fetch, adapter } = build();
    for (const content of [
      Buffer.from("invalid"),
      Buffer.concat([input.content, Buffer.alloc(25 * 1024 * 1024)])
    ])
      expect((await adapter.recognize({ ...input, content })).status).toBe("unavailable");
    await adapter.recognize({ ...input, signal: AbortSignal.abort() });
    await createGeminiOcrAdapter({ apiKey: "", model: "synthetic-model", fetch }).recognize(input);
    await createGeminiOcrAdapter({ apiKey: "synthetic", model: "", fetch }).recognize(input);
    expect(fetch).not.toHaveBeenCalled();
    expect(() => geminiDocumentDestination("invalid?key=value")).toThrow();
  });
  it("não repete HTTP, erro de stream, corpo excedente ou falha de transporte", async () => {
    for (const transport of [
      vi.fn(async () => new Response("private-error", { status: 503 })),
      vi.fn(async () => new Response(null)),
      vi.fn(async () => new Response("x".repeat(1_000_001))),
      vi.fn(
        async () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.error(new Error("private"));
              }
            })
          )
      ),
      vi.fn(async () => {
        throw new Error("private");
      })
    ]) {
      expect(await build(transport).adapter.recognize(input)).toEqual({
        status: "unavailable",
        reason: "failed"
      });
      expect(transport).toHaveBeenCalledTimes(1);
    }
  });
  it("ordena páginas completas sem inventar índice", async () => {
    const { adapter } = build(
      vi.fn(async () => response(envelope(JSON.stringify({ pages: [pages[1], pages[0]] }))))
    );
    expect(await adapter.recognize(input)).toEqual({ status: "completed", pages });
  });
});
