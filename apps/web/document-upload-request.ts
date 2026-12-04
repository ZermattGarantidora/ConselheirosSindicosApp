type FetchDocumentRequest = (url: string, init?: RequestInit) => Promise<Response>;

type UploadRequestInput = Readonly<{
  condominiumId: string;
  content: BodyInit;
  title: string;
  documentType: string;
  chatId?: string;
  mediaType?:
    | "application/pdf"
    | "image/jpeg"
    | "image/png"
    | "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  authMode: "real" | "development";
  developmentUserId?: string;
  signal?: AbortSignal;
  requestId?: string;
  documentSize?: number;
}>;

function developmentHeaders(input: UploadRequestInput): Record<string, string> {
  return input.authMode === "development" && input.developmentUserId !== undefined
    ? { "x-development-user-id": input.developmentUserId }
    : {};
}

export async function requestDocumentUploadWithAuthorizationRecovery(
  fetchRequest: FetchDocumentRequest,
  input: UploadRequestInput
): Promise<Response> {
  const condominiumId = encodeURIComponent(input.condominiumId);
  const sendDocument = () =>
    fetchRequest(`/v1/condominiums/${condominiumId}/documents`, {
      method: "POST",
      credentials: "same-origin",
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      headers: {
        "content-type": input.mediaType ?? "application/pdf",
        ...developmentHeaders(input),
        "x-document-title": encodeURIComponent(input.title),
        "x-document-type": input.documentType,
        ...(input.chatId === undefined ? {} : { "x-chat-id": input.chatId }),
        ...(input.requestId === undefined ? {} : { "x-conversation-request-id": input.requestId }),
        ...(input.documentSize === undefined
          ? {}
          : { "x-document-size": String(input.documentSize) }),
        "x-document-validity-confirmed": "true"
      },
      body: input.content
    });

  const firstResponse = await sendDocument();
  if (firstResponse.status !== 401 && firstResponse.status !== 403) return firstResponse;

  const contextResponse = await fetchRequest(`/v1/condominiums/${condominiumId}/context`, {
    credentials: "same-origin",
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    headers: developmentHeaders(input)
  });
  if (!contextResponse.ok) return firstResponse;

  const context = (await contextResponse.json().catch(() => undefined)) as
    Readonly<{ condominiumId?: unknown; permissions?: unknown }> | undefined;
  if (
    context?.condominiumId !== input.condominiumId ||
    !Array.isArray(context.permissions) ||
    !context.permissions.includes("document:upload")
  ) {
    return firstResponse;
  }

  return sendDocument();
}
