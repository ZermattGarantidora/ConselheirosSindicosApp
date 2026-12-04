import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { getDocument as createPdfDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PrivatePdfRangeSource } from "./bounded-private-pdf.js";

export const maximumPdfPageCount = 500;
const standardFontDataUrl = fileURLToPath(
  new URL("../../../node_modules/pdfjs-dist/standard_fonts/", import.meta.url)
).replaceAll("\\", "/");

export type ExtractedPdfPage = Readonly<{
  pageIndex: number;
  pageNumber: number;
  extractedText: string;
  contentSha256: string;
  extractionMethod: "pdf_text";
  qualityScore: number;
}>;

export class PdfTextExtractionError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "PdfTextExtractionError";
  }
}

function normalizePageText(items: readonly unknown[]): string {
  let text = "";

  for (const item of items) {
    if (
      typeof item === "object" &&
      item !== null &&
      "str" in item &&
      typeof item.str === "string"
    ) {
      text += item.str.replaceAll(/[ \t\f\v]+/g, " ");
      text += "hasEOL" in item && item.hasEOL === true ? "\n" : " ";
    }
  }

  return text
    .replaceAll(/ *\n */g, "\n")
    .replaceAll(/\n{3,}/g, "\n\n")
    .replaceAll(/ {2,}/g, " ")
    .trim();
}

async function extractPdfPages(
  input: Buffer | PrivatePdfRangeSource
): Promise<readonly ExtractedPdfPage[]> {
  let loadingTask: ReturnType<typeof createPdfDocument> | undefined;
  let rejectRange: (reason: Error) => void = () => undefined;
  const rangeFailure = new Promise<never>((_resolve, reject) => {
    rejectRange = reject;
  });
  // Não gera rejeição não tratada caso a falha de leitura coincida com destroy.
  void rangeFailure.catch(() => undefined);

  try {
    const { getDocument, PDFDataRangeTransport } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    if (Buffer.isBuffer(input)) {
      loadingTask = getDocument({
        data: new Uint8Array(input),
        stopAtErrors: true,
        standardFontDataUrl
      });
    } else {
      const source = input;
      let stopped = false;
      class PrivateRangeTransport extends PDFDataRangeTransport {
        public override requestDataRange(begin: number, end: number): void {
          void source
            .readRange(begin, end)
            .then((bytes) => {
              if (!stopped) this.onDataRange(begin, bytes);
            })
            .catch(() => {
              rejectRange(
                new PdfTextExtractionError("A leitura privada do PDF não foi concluída.")
              );
            });
        }
        public override abort(): void {
          stopped = true;
        }
      }
      loadingTask = getDocument({
        range: new PrivateRangeTransport(source.byteLength, new Uint8Array(), true),
        rangeChunkSize: 256 * 1024,
        disableStream: true,
        disableAutoFetch: true,
        stopAtErrors: true,
        standardFontDataUrl
      });
    }
    const pdf = await Promise.race([loadingTask.promise, rangeFailure]);

    if (pdf.numPages > maximumPdfPageCount) {
      throw new PdfTextExtractionError("O PDF excede o limite de páginas permitido.");
    }

    const pages: ExtractedPdfPage[] = [];

    for (let pageIndex = 0; pageIndex < pdf.numPages; pageIndex += 1) {
      const page = await Promise.race([pdf.getPage(pageIndex + 1), rangeFailure]);
      const textContent = await Promise.race([page.getTextContent(), rangeFailure]);
      const extractedText = normalizePageText(textContent.items);
      page.cleanup();

      pages.push(
        Object.freeze({
          pageIndex,
          pageNumber: pageIndex + 1,
          extractedText,
          contentSha256: createHash("sha256").update(extractedText).digest("hex"),
          extractionMethod: "pdf_text",
          qualityScore: extractedText.length === 0 ? 0 : 1
        })
      );
    }

    return Object.freeze(pages);
  } catch (error: unknown) {
    if (error instanceof PdfTextExtractionError) {
      throw error;
    }

    throw new PdfTextExtractionError("Não foi possível extrair texto do PDF.");
  } finally {
    await loadingTask?.destroy();
  }
}

export function extractPdfTextByPage(content: Buffer): Promise<readonly ExtractedPdfPage[]> {
  return extractPdfPages(content);
}

/** O chamador fecha a capacidade privada; não aceita paths ou URLs de usuário. */
export function extractPdfTextByPageFromRanges(
  source: PrivatePdfRangeSource
): Promise<readonly ExtractedPdfPage[]> {
  return extractPdfPages(source);
}
