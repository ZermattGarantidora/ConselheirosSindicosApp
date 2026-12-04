import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { createLargeSyntheticPdf } from "./large-document-api.js";
import type { SyntheticBrowserRequest } from "../../scripts/synthetic-browser-fixture.js";

export const browserUploadUser = "synthetic-browser-uploader";
export const browserUploadCondominium = "synthetic-browser-condominium";
export const browserUploadBase = `/v1/condominiums/${browserUploadCondominium}/documents`;
export const browserUploadSha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

/** Somente stubs HTTP explícitos. Não cria API, journal durável, SQL ou modelo. */
export function largeUploadBrowserFixture() {
  const original = createLargeSyntheticPdf();
  const changed = Buffer.from(original);
  changed[changed.length - 5000] = 121; // objeto PDF não referenciado; mesma estrutura/tamanho
  const expected = { requestId: "", chatId: "", title: "", sha256: browserUploadSha(original) };
  const state = {
    capability: "available" as "available" | "expired" | "disabled",
    deferCapabilities: false,
    capabilities: [] as Array<(kind?: "available" | "expired" | "disabled") => void>,
    posts: [] as { requestId: string; bytes: number; sha256: string; chatId: string }[],
    receiptReads: [] as string[],
    questionWrites: [] as string[],
    unexpected: [] as string[],
    committed: false
  };
  const uploaded = {
    documentId: "synthetic-browser-document",
    documentVersionId: "synthetic-browser-version",
    processingStatus: "uploaded",
    validityStatus: "confirmed"
  };
  const context = {
    condominiumId: browserUploadCondominium,
    role: "manager",
    permissions: ["document:read", "document:upload"],
    preferredName: "Pessoa Fictícia"
  };
  const capability = (kind = state.capability) => ({
    version: 1,
    scope: { userId: browserUploadUser, condominiumId: browserUploadCondominium },
    maximumPdfBytes: (kind === "disabled" ? 25 : 160) * 1024 * 1024,
    maximumImageBytes: 10 * 1024 * 1024,
    maximumDocxBytes: 10 * 1024 * 1024,
    expiresAt: new Date(Date.now() + (kind === "expired" ? -1000 : 30_000)).toISOString(),
    largePdf:
      kind === "disabled"
        ? { status: "disabled" }
        : {
            status: "available",
            transport: "binary-stream",
            timeoutMs: 120_000,
            maximumActiveUploads: 1
          }
  });
  const response = (body: unknown, statusCode = 200) => ({
    statusCode,
    headers: { "content-type": "application/json" },
    rawPayload: Buffer.from(JSON.stringify(body))
  });
  const emptyTimeline = () => ({ entries: [], nextCursor: null, durable: true });
  const inject = async (input: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    payload?: Buffer;
  }) => {
    const url = new URL(input.url, "http://synthetic.invalid"),
      path = url.pathname,
      method = input.method;
    if (path === "/v1/runtime")
      return response({ aiProvider: "local", authMode: "development", accessCodeEnabled: true });
    if (path === "/v1/access/session") return response({ userId: browserUploadUser });
    if (path === "/v1/chat/bootstrap" || path.endsWith("/context")) return response(context);
    if (path === "/v1/chat/setup-history") return response(emptyTimeline());
    if (path === "/v1/chat/setup-message")
      return response({ message: "FICTÍCIO. Como posso ajudar?" });
    if (path === "/v1/chat/feedback-capability") return response({ canReview: false });
    if (path === "/v1/support/capability") return response({ enabled: false, canReview: false });
    if (path === "/v1/condominiums" || path === "/v1/chat/condominiums")
      return response({
        condominiums: [
          { condominiumId: browserUploadCondominium, name: "Condomínio Fictício", unitCount: 10 }
        ]
      });
    if (path.endsWith("/chats") && method === "GET")
      return response({ chats: [], nextCursor: null });
    if (path.endsWith("/chats") && method === "POST") {
      const body = JSON.parse(input.payload?.toString() ?? "{}");
      return response(
        {
          ...body,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          attachments: []
        },
        201
      );
    }
    if (path.endsWith("/messages")) return response(emptyTimeline());
    if (path.endsWith("/document-proposals")) return response({ proposals: [] });
    if (path.endsWith("/history"))
      return response({ entries: [], attachments: [], nextCursor: null });
    if (path === `${browserUploadBase}/upload-capabilities`) {
      if (state.deferCapabilities)
        return new Promise<ReturnType<typeof response>>((resolve) =>
          state.capabilities.push((kind = "available") => resolve(response(capability(kind))))
        );
      return response(capability());
    }
    if (path.includes("/uploads/") && path.endsWith("/receipt")) {
      state.receiptReads.push(url.pathname);
      assert.equal(path, `${browserUploadBase}/uploads/${expected.requestId}/receipt`);
      assert.equal(url.searchParams.get("chatId"), expected.chatId);
      return response(
        {
          requestId: expected.requestId,
          scope: {
            userId: browserUploadUser,
            condominiumId: browserUploadCondominium,
            chatId: expected.chatId
          },
          status: state.committed ? "confirmed" : "unconfirmed",
          ...(state.committed ? { upload: uploaded } : {})
        },
        state.committed ? 200 : 202
      );
    }
    if (path === browserUploadBase && method === "GET")
      return response({
        documents: state.committed
          ? [
              {
                ...uploaded,
                condominiumId: browserUploadCondominium,
                title: expected.title,
                documentType: "other",
                versionNumber: 1,
                createdAt: new Date().toISOString(),
                processingStatus: "needs_review",
                isFinancialStatement: false
              }
            ]
          : []
      });
    if (path.endsWith("/questions") && method === "POST") {
      state.questionWrites.push(input.payload?.toString() ?? "");
      return response({ message: "FICTÍCIO. Pergunta não autorizada pelo ensaio." }, 500);
    }
    state.unexpected.push(`${method} ${path}`);
    return response({ message: "Rota não prevista no stub sintético." }, 501);
  };
  return {
    state,
    original,
    changed,
    expected,
    // O adaptador satisfaz apenas o contrato HTTP usado pelo helper; não é Fastify real.
    http: { inject: inject as unknown as FastifyInstance["inject"] },
    accept(request: SyntheticBrowserRequest) {
      const headers = request.headers(),
        body = request.postDataBuffer();
      assert.equal(new URL(request.url()).pathname, browserUploadBase);
      assert(body);
      assert.equal(headers["content-type"], "application/pdf");
      assert.equal(headers["x-document-size"], String(original.length));
      assert.equal(body.length, original.length);
      assert.equal(body.subarray(0, 5).toString(), "%PDF-");
      assert.equal(browserUploadSha(body), expected.sha256);
      assert.match(headers["x-conversation-request-id"] ?? "", /^[a-f0-9-]{36}$/iu);
      assert.equal(headers["x-conversation-chat-id"], headers["x-chat-id"]);
      for (const forbidden of ["x-document-sha256", "x-document-policy", "x-document-approval"])
        assert.equal(headers[forbidden], undefined);
      expected.requestId = headers["x-conversation-request-id"]!;
      expected.chatId = headers["x-chat-id"]!;
      expected.title = decodeURIComponent(headers["x-document-title"]!);
      state.posts.push({
        requestId: expected.requestId,
        chatId: expected.chatId,
        bytes: body.length,
        sha256: browserUploadSha(body)
      });
      state.committed = true;
      return response(uploaded, 202);
    }
  };
}
