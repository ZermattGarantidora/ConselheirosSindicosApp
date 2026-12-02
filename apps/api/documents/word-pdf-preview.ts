import { createHash } from "node:crypto";
import { assertDocxPreviewSafe } from "./extract-docx-text.js";

export const maximumPreviewPdfBytes = 32 * 1024 * 1024;
export class WordPdfPreviewError extends Error {
  constructor(readonly reason: "busy" | "invalid" | "unavailable" | "timeout") {
    super(
      reason === "busy"
        ? "Outra prévia está sendo preparada. Aguarde alguns instantes e tente novamente."
        : reason === "timeout"
          ? "A prévia demorou mais que o esperado. Tente novamente ou baixe o original."
          : "Não foi possível preparar a prévia em PDF. Você pode baixar o Word original."
    );
  }
}

export type WordPdfRenderer = (content: Buffer) => Promise<Buffer>;
export type WordPdfPreview = (
  input: Readonly<{
    condominiumId: string;
    documentVersionId: string;
    content: Buffer;
  }>
) => Promise<Buffer>;

export function assertPreviewPdf(content: Buffer): void {
  if (
    content.length > maximumPreviewPdfBytes ||
    !content.subarray(0, 5).equals(Buffer.from("%PDF-")) ||
    !content.subarray(-1024).includes(Buffer.from("%%EOF"))
  )
    throw new WordPdfPreviewError("invalid");
}

/** Only authorized routes call this cache; cached bytes never bypass their authorization. */
export function createWordPdfPreview(
  render: WordPdfRenderer,
  options: Readonly<{ now?: () => number; cacheBytes?: number; ttlMs?: number }> = {}
): WordPdfPreview {
  const now = options.now ?? Date.now;
  const limit = options.cacheBytes ?? maximumPreviewPdfBytes;
  const ttl = options.ttlMs ?? 5 * 60_000;
  const cache = new Map<string, { content: Buffer; expiresAt: number }>();
  const pending = new Map<string, Promise<Buffer>>();
  let cachedBytes = 0;
  const remove = (key: string) => {
    const entry = cache.get(key);
    if (entry) cachedBytes -= entry.content.length;
    cache.delete(key);
  };
  return async ({ condominiumId, documentVersionId, content }) => {
    const key = JSON.stringify([
      "word-pdf-v1",
      condominiumId,
      documentVersionId,
      createHash("sha256").update(content).digest("hex")
    ]);
    for (const [id, entry] of cache) if (entry.expiresAt <= now()) remove(id);
    const cached = cache.get(key);
    if (cached) {
      cache.delete(key);
      cache.set(key, cached);
      return Buffer.from(cached.content);
    }
    const existing = pending.get(key);
    if (existing) return Buffer.from(await existing);
    if (pending.size) throw new WordPdfPreviewError("busy");
    try {
      assertDocxPreviewSafe(content);
    } catch {
      throw new WordPdfPreviewError("invalid");
    }
    const work = Promise.resolve().then(async () => {
      try {
        const pdf = await render(content);
        assertPreviewPdf(pdf);
        if (pdf.length <= limit) {
          while (cachedBytes + pdf.length > limit) remove(cache.keys().next().value!);
          cache.set(key, { content: Buffer.from(pdf), expiresAt: now() + ttl });
          cachedBytes += pdf.length;
        }
        return pdf;
      } catch (error) {
        if (error instanceof WordPdfPreviewError) throw error;
        throw new WordPdfPreviewError("unavailable");
      } finally {
        pending.delete(key);
      }
    });
    pending.set(key, work);
    return Buffer.from(await work);
  };
}
