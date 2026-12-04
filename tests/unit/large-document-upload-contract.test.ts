import { describe, expect, it } from "vitest";
import {
  isDocumentUploadCapabilities,
  isDocumentUploadReceipt,
  maximumLargePdfUploadBytes,
  standardDocxUploadBytes,
  standardImageUploadBytes,
  standardPdfUploadBytes
} from "../../apps/shared/large-document-upload.js";
const now = Date.parse("2026-12-03T12:00:00.000Z"),
  scope = { userId: "synthetic-user", condominiumId: "synthetic-condominium" };
const capability = () => ({
  version: 1,
  scope,
  maximumPdfBytes: maximumLargePdfUploadBytes,
  maximumImageBytes: standardImageUploadBytes,
  maximumDocxBytes: standardDocxUploadBytes,
  expiresAt: new Date(now + 30_000).toISOString(),
  largePdf: {
    status: "available",
    transport: "binary-stream",
    timeoutMs: 120000,
    maximumActiveUploads: 1
  }
});
describe("contrato de capacidade e recibo documental", () => {
  it("aceita grande apenas no escopo, prazo e limites emitidos pelo servidor", () => {
    expect(isDocumentUploadCapabilities(capability(), scope, now)).toBe(true);
    expect(
      isDocumentUploadCapabilities(
        {
          ...capability(),
          maximumPdfBytes: standardPdfUploadBytes,
          largePdf: { status: "disabled" }
        },
        scope,
        now
      )
    ).toBe(true);
    expect(isDocumentUploadCapabilities(capability(), { ...scope, userId: "foreign" }, now)).toBe(
      false
    );
    expect(
      isDocumentUploadCapabilities(capability(), { ...scope, condominiumId: "foreign" }, now)
    ).toBe(false);
  });
  it.each([
    undefined,
    null,
    {},
    { ...capability(), maximumPdfBytes: maximumLargePdfUploadBytes + 1 },
    { ...capability(), maximumPdfBytes: 1 },
    { ...capability(), maximumImageBytes: maximumLargePdfUploadBytes },
    { ...capability(), expiresAt: new Date(now).toISOString() },
    { ...capability(), expiresAt: new Date(now + 30_001).toISOString() },
    { ...capability(), largePdf: { status: "disabled" } },
    {
      ...capability(),
      largePdf: {
        status: "available",
        transport: "json-base64",
        timeoutMs: 120000,
        maximumActiveUploads: 1
      }
    }
  ])("recusa capacidade inválida/expirada %j", (value) => {
    expect(isDocumentUploadCapabilities(value, scope, now)).toBe(false);
  });
  it("recibo confirmado não se confunde com ausência de confirmação ou outro ator/chat", () => {
    const expected = {
      requestId: "synthetic-request",
      scope: { ...scope, chatId: "synthetic-chat" }
    };
    expect(isDocumentUploadReceipt({ ...expected, status: "unconfirmed" }, expected)).toBe(true);
    expect(
      isDocumentUploadReceipt(
        {
          ...expected,
          status: "confirmed",
          upload: { documentId: "doc", documentVersionId: "version" }
        },
        expected
      )
    ).toBe(true);
    expect(isDocumentUploadReceipt({ ...expected, status: "confirmed" }, expected)).toBe(false);
    expect(isDocumentUploadReceipt({ ...expected, status: "received" }, expected)).toBe(false);
    expect(
      isDocumentUploadReceipt(
        { ...expected, status: "unconfirmed", scope: { ...expected.scope, chatId: "foreign" } },
        expected
      )
    ).toBe(false);
    expect(
      isDocumentUploadReceipt(
        { ...expected, status: "unconfirmed", requestId: "foreign" },
        expected
      )
    ).toBe(false);
  });
});
