import {
  isDocumentUploadCapabilities,
  isDocumentUploadReceipt,
  standardPdfUploadBytes,
  type DocumentUploadCapabilities,
  type DocumentUploadReceiptScope,
  type DocumentUploadScope
} from "../shared/large-document-upload.js";
import { requestDocumentUploadWithAuthorizationRecovery } from "./document-upload-request.js";

type Request = (url: string, init?: RequestInit) => Promise<Response>;

export async function loadDocumentUploadCapabilities(
  request: Request,
  input: Readonly<{
    scope: DocumentUploadScope;
    headers: Readonly<Record<string, string>>;
    signal?: AbortSignal;
  }>
): Promise<DocumentUploadCapabilities | undefined> {
  try {
    const response = await request(
      `/v1/condominiums/${encodeURIComponent(input.scope.condominiumId)}/documents/upload-capabilities`,
      {
        credentials: "same-origin",
        cache: "no-store",
        headers: input.headers,
        ...(input.signal === undefined ? {} : { signal: input.signal })
      }
    );
    if (!response.ok || input.signal?.aborted) return undefined;
    const body: unknown = await response.json();
    return !input.signal?.aborted && isDocumentUploadCapabilities(body, input.scope)
      ? body
      : undefined;
  } catch {
    return undefined;
  }
}

export type LargeDocumentUploadInput = Readonly<{
  scope: DocumentUploadReceiptScope;
  file: File;
  title: string;
  documentType: string;
  authMode: "real" | "development";
  developmentUserId?: string;
  signal: AbortSignal;
}>;

type PendingUpload = Readonly<{
  requestId: string;
  file: File;
}>;

/** Metadados localizam a operação incerta; somente o servidor comprova os bytes. */
export function createLargeDocumentUploadSession(nextId: () => string = () => crypto.randomUUID()) {
  const pending = new Map<string, PendingUpload>();
  return {
    async send(request: Request, input: LargeDocumentUploadInput): Promise<Response> {
      input.signal.throwIfAborted();
      const key = JSON.stringify([
        input.scope.userId,
        input.scope.condominiumId,
        input.scope.chatId,
        input.title,
        input.documentType,
        input.file.name,
        input.file.size,
        input.file.type,
        input.file.lastModified
      ]);
      const previous = pending.get(key);
      const operation = previous ?? { requestId: nextId(), file: input.file };
      // Antes de qualquer I/O: falhas de transporte também conservam a identidade.
      pending.set(key, operation);
      let deniedResponse: Response | undefined;
      const transport: Request = async (url, init) => {
        try {
          const response = await request(url, init);
          if (init?.method === "POST" && (response.status === 401 || response.status === 403))
            deniedResponse = response;
          return response;
        } catch (error) {
          // Uma falha da revalidação auxiliar não substitui a negativa HTTP já recebida.
          if (error instanceof TypeError && url.endsWith("/context") && deniedResponse)
            return deniedResponse;
          if (error instanceof TypeError)
            throw new Error(
              "O recebimento do arquivo ainda não foi confirmado. Tente novamente para conferir o estado deste envio."
            );
          throw error;
        }
      };
      const headers =
        input.authMode === "development" && input.developmentUserId !== undefined
          ? { "x-development-user-id": input.developmentUserId }
          : {};
      const expected = { requestId: operation.requestId, scope: input.scope };
      if (previous !== undefined) {
        const receiptResponse = await transport(
          `/v1/condominiums/${encodeURIComponent(input.scope.condominiumId)}/documents/uploads/${encodeURIComponent(operation.requestId)}/receipt?chatId=${encodeURIComponent(input.scope.chatId)}`,
          {
            credentials: "same-origin",
            cache: "no-store",
            headers,
            signal: input.signal
          }
        );
        const receipt: unknown = await receiptResponse.json().catch(() => undefined);
        input.signal.throwIfAborted();
        if (
          !isDocumentUploadReceipt(receipt, expected) ||
          (receipt.status === "confirmed"
            ? receiptResponse.status !== 200
            : receiptResponse.status !== 202)
        )
          throw new Error(
            "Não foi possível conferir o envio anterior. Tente novamente sem reenviar outro arquivo."
          );
        // Um File novo precisa de POST com a MESMA chave para conferir o fingerprint real.
        if (receipt.status === "confirmed" && input.file === operation.file) {
          pending.delete(key);
          return Response.json(receipt.upload, { status: 202 });
        }
      }

      const capability = await loadDocumentUploadCapabilities(request, {
        scope: input.scope,
        headers,
        signal: input.signal
      });
      input.signal.throwIfAborted();
      if (
        capability?.largePdf.status !== "available" ||
        input.file.size <= standardPdfUploadBytes ||
        input.file.size > capability.maximumPdfBytes
      )
        throw new Error(
          "O envio deste PDF grande não está disponível agora. O limite padrão é 25 MiB."
        );

      const response = await requestDocumentUploadWithAuthorizationRecovery(transport, {
        condominiumId: input.scope.condominiumId,
        content: input.file,
        title: input.title,
        documentType: input.documentType,
        chatId: input.scope.chatId,
        mediaType: "application/pdf",
        authMode: input.authMode,
        ...(input.developmentUserId === undefined
          ? {}
          : { developmentUserId: input.developmentUserId }),
        requestId: operation.requestId,
        documentSize: input.file.size,
        signal: input.signal
      });
      if (response.ok) {
        const upload: unknown = await response
          .clone()
          .json()
          .catch(() => undefined);
        input.signal.throwIfAborted();
        if (!isDocumentUploadReceipt({ ...expected, status: "confirmed", upload }, expected))
          throw new Error(
            "O envio ainda não foi confirmado. Confira o estado antes de tentar novamente."
          );
        pending.delete(key);
      }
      return response;
    }
  };
}
