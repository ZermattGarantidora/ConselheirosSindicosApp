export const standardPdfUploadBytes = 25 * 1024 * 1024;
export const maximumLargePdfUploadBytes = 160 * 1024 * 1024;
export const standardImageUploadBytes = 10 * 1024 * 1024;
export const standardDocxUploadBytes = 10 * 1024 * 1024;
export const largePdfUploadTimeoutMs = 120_000;
export const uploadCapabilitiesTtlMs = 30_000;

export type DocumentUploadScope = Readonly<{ userId: string; condominiumId: string }>;
export type DocumentUploadCapabilities = Readonly<{
  version: 1;
  scope: DocumentUploadScope;
  maximumPdfBytes: number;
  maximumImageBytes: typeof standardImageUploadBytes;
  maximumDocxBytes: typeof standardDocxUploadBytes;
  expiresAt: string;
  largePdf:
    | Readonly<{ status: "disabled" }>
    | Readonly<{
        status: "available";
        transport: "binary-stream";
        timeoutMs: typeof largePdfUploadTimeoutMs;
        maximumActiveUploads: 1;
      }>;
}>;
export type DocumentUploadReceiptScope = DocumentUploadScope & Readonly<{ chatId: string }>;
export type ConfirmedDocumentUpload = Readonly<
  Record<string, unknown> & {
    documentId: string;
    documentVersionId: string;
  }
>;
export type DocumentUploadReceipt = Readonly<{
  requestId: string;
  scope: DocumentUploadReceiptScope;
}> &
  (
    | Readonly<{ status: "unconfirmed" }>
    | Readonly<{ status: "confirmed"; upload: ConfirmedDocumentUpload }>
  );

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= 200;

export function isDocumentUploadCapabilities(
  value: unknown,
  expected: DocumentUploadScope,
  now = Date.now()
): value is DocumentUploadCapabilities {
  if (
    !record(value) ||
    value.version !== 1 ||
    !record(value.scope) ||
    value.scope.userId !== expected.userId ||
    value.scope.condominiumId !== expected.condominiumId ||
    !text(expected.userId) ||
    !text(expected.condominiumId) ||
    !Number.isSafeInteger(value.maximumPdfBytes) ||
    typeof value.maximumPdfBytes !== "number" ||
    value.maximumPdfBytes < standardPdfUploadBytes ||
    value.maximumPdfBytes > maximumLargePdfUploadBytes ||
    value.maximumImageBytes !== standardImageUploadBytes ||
    value.maximumDocxBytes !== standardDocxUploadBytes ||
    typeof value.expiresAt !== "string" ||
    !record(value.largePdf)
  )
    return false;
  const expiry = Date.parse(value.expiresAt);
  if (
    !Number.isFinite(expiry) ||
    expiry <= now ||
    expiry > now + uploadCapabilitiesTtlMs ||
    new Date(expiry).toISOString() !== value.expiresAt
  )
    return false;
  return value.largePdf.status === "disabled"
    ? value.maximumPdfBytes === standardPdfUploadBytes
    : value.largePdf.status === "available" &&
        value.maximumPdfBytes > standardPdfUploadBytes &&
        value.largePdf.transport === "binary-stream" &&
        value.largePdf.timeoutMs === largePdfUploadTimeoutMs &&
        value.largePdf.maximumActiveUploads === 1;
}

export function isDocumentUploadReceipt(
  value: unknown,
  expected: Readonly<{ requestId: string; scope: DocumentUploadReceiptScope }>
): value is DocumentUploadReceipt {
  if (
    !record(value) ||
    !record(value.scope) ||
    !text(value.requestId) ||
    !text(expected.scope.userId) ||
    !text(expected.scope.condominiumId) ||
    !text(expected.scope.chatId) ||
    value.requestId !== expected.requestId ||
    value.scope.userId !== expected.scope.userId ||
    value.scope.condominiumId !== expected.scope.condominiumId ||
    value.scope.chatId !== expected.scope.chatId
  )
    return false;
  return (
    value.status === "unconfirmed" ||
    (value.status === "confirmed" &&
      record(value.upload) &&
      text(value.upload.documentId) &&
      text(value.upload.documentVersionId))
  );
}
