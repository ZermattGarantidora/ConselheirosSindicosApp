import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { createSyntheticPdf } from "./synthetic-pdfs.js";
import type { TimelineEntry } from "../../apps/web/conversation-timeline.js";

/** Stubs HTTP explícitos: não autentica usuário real, não persiste em banco e não chama IA. */
export function siteFlowsBrowserFixture(mode: "new" | "pending" | "existing") {
  const condominiumId = "synthetic-site-a";
  const chatId = "synthetic-site-old-chat";
  const fixedDate = "2026-12-07T12:00:00.000Z";
  const context = {
    condominiumId,
    role: "manager",
    permissions: ["document:read", "document:upload", "question:ask"],
    preferredName: "Pessoa Fictícia"
  };
  const entry = (id: string, kind: string, text: string): TimelineEntry =>
    ({
      id,
      sequence: 1,
      createdAt: fixedDate,
      messages: [{ id: `${id}:assistant`, role: "assistant", kind, text }],
      metadata: {}
    }) as TimelineEntry;
  const pending: TimelineEntry[] = [
    {
      ...entry("synthetic-pending", "setup", "FICTÍCIO. Quantos condomínios você administra?"),
      metadata: { setup: { stage: "condominium_count", managerName: "Pessoa Fictícia" } }
    }
  ];
  const history: TimelineEntry[] = [
    entry("synthetic-old-setup", "setup", "FICTÍCIO. Cadastro anterior confirmado."),
    {
      ...entry("synthetic-old-upload", "document_status", "FICTÍCIO. Documento registrado."),
      messages: [
        { id: "synthetic-upload-user", role: "user", kind: "upload", text: "FICTICIO-site.pdf" },
        {
          id: "synthetic-upload-status",
          role: "assistant",
          kind: "document_status",
          text: "FICTÍCIO. Documento registrado."
        }
      ],
      metadata: { documentVersionId: "synthetic-site-version" }
    },
    entry("synthetic-old-answer", "question_answer", "FICTÍCIO. Resposta original preservada.")
  ];
  const state = {
    session: mode !== "new",
    rejectLogin: true,
    rateLimitLogin: false,
    failSessionRead: false,
    failSetupTurn: false,
    loseSetupAck: false,
    failCodeRead: true,
    failLogout: true,
    revoked: false,
    bootstrapExists: mode !== "new",
    setup: mode === "pending" ? pending : ([] as TimelineEntry[]),
    requests: [] as {
      method: string;
      path: string;
      body?: Record<string, unknown>;
      requestId?: string;
    }[],
    unexpected: [] as string[],
    creations: [] as Record<string, unknown>[],
    feedbackPosts: [] as Record<string, unknown>[],
    feedback: new Map<string, Record<string, unknown>>(),
    setupReceipts: new Map<string, { body: string; result: unknown }>(),
    chats: [
      {
        id: chatId,
        title: "FICTÍCIO. Conversa anterior",
        createdAt: fixedDate,
        updatedAt: fixedDate
      }
    ],
    timeline: new Map([[chatId, history]]),
    fileReads: 0
  };
  const pdf = createSyntheticPdf([
    "FICTICIO. Original privado de teste.",
    "FICTICIO. Segunda pagina."
  ]);
  const response = (body: unknown, statusCode = 200) => ({
    statusCode,
    headers: { "content-type": "application/json", "cache-control": "private, no-store" },
    rawPayload: Buffer.from(JSON.stringify(body))
  });
  const page = (entries: readonly TimelineEntry[], setup = false) => ({
    entries,
    nextCursor: null,
    durable: true,
    ...(setup ? { setupSessionId: "synthetic-site-setup-session" } : {})
  });
  const inject = async (input: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    payload?: Buffer;
  }) => {
    const url = new URL(input.url, "http://synthetic.invalid"),
      path = url.pathname;
    const body = input.payload?.length
      ? (JSON.parse(input.payload.toString()) as Record<string, unknown>)
      : {};
    const method = input.method;
    state.requests.push({
      method,
      path,
      ...(method === "POST" ? { body } : {}),
      ...(input.headers?.["x-conversation-request-id"]
        ? { requestId: input.headers["x-conversation-request-id"] }
        : {})
    });
    if (path === "/v1/runtime")
      return response({ authMode: "real", aiProvider: "openai", accessCodeEnabled: true });
    if (path === "/v1/access/session" && state.failSessionRead) {
      state.failSessionRead = false;
      return response({}, 503);
    }
    if (path === "/v1/access/session")
      return response(
        state.session ? { userId: "synthetic-site-user" } : {},
        state.session ? 200 : 401
      );
    if (path === "/v1/access/login") {
      if (state.rateLimitLogin) return response({}, 429);
      if (state.rejectLogin) return response({}, 401);
      state.session = true;
      return response({ userId: "synthetic-site-user" });
    }
    if (path === "/v1/access/code" && state.failCodeRead) {
      state.failCodeRead = false;
      return response({}, 503);
    }
    if (path === "/v1/access/code")
      return response({ code: "AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-0000-1111" });
    if (path === "/v1/access/logout") {
      if (state.failLogout) {
        state.failLogout = false;
        return response({}, 503);
      }
      state.session = false;
      return response({ loggedOut: true });
    }
    if (path === "/v1/chat/bootstrap")
      return response(state.bootstrapExists ? context : {}, state.bootstrapExists ? 200 : 404);
    if (path === "/v1/chat/setup-history") return response(page(state.setup, true));
    if (path === "/v1/chat/feedback-capability") return response({ canReview: false });
    if (path === "/v1/support/capability") return response({ enabled: false, canReview: false });
    if (path === "/v1/chat/condominiums" || (path === "/v1/condominiums" && method === "GET"))
      return response({
        condominiums: state.bootstrapExists
          ? [{ condominiumId, name: "FICTÍCIO. Condomínio A", detail: "10 unidades" }]
          : []
      });
    if (path === "/v1/chat/setup-message") {
      const messages: Record<string, string> = {
        welcome: "FICTÍCIO. Como você prefere ser chamado?",
        returning: "FICTÍCIO. Bem-vinda de volta.",
        new_conversation: "FICTÍCIO. Nova conversa, mesmo condomínio.",
        create_another: "FICTÍCIO. Qual o nome do novo condomínio?"
      };
      assert(typeof body.stage === "string");
      assert(messages[body.stage], `stage inesperado ${body.stage}`);
      return response({ message: messages[body.stage] });
    }
    if (path === "/v1/chat/setup-turn") {
      const requestId = input.headers?.["x-conversation-request-id"];
      assert(requestId);
      const receipt = state.setupReceipts.get(requestId);
      if (receipt) {
        assert.equal(JSON.stringify(body), receipt.body, "Replay exige o payload exato.");
        return response(receipt.result);
      }
      if (state.failSetupTurn) {
        state.failSetupTurn = false;
        return response({ message: "FICTÍCIO. Serviço temporariamente indisponível." }, 503);
      }
      const stages: Record<string, { field: string; value: string | number; message: string }> = {
        manager_name: {
          field: "manager_name",
          value: "Pessoa Fictícia",
          message: "FICTÍCIO. Quantos condomínios administra?"
        },
        condominium_count: {
          field: "condominium_count",
          value: 1,
          message: "FICTÍCIO. Qual o nome do condomínio?"
        },
        condominium_name: {
          field: "condominium_name",
          value: "FICTÍCIO. Novo condomínio",
          message: "FICTÍCIO. Quantas unidades?"
        },
        unit_count: { field: "unit_count", value: 10, message: "FICTÍCIO. Cadastro confirmado." }
      };
      const next = stages[String(body.stage)];
      assert(next, `etapa não prevista ${body.stage}`);
      const result = {
        intent: "answer",
        update: { field: next.field, value: next.value },
        message: next.message
      };
      state.setupReceipts.set(requestId, { body: JSON.stringify(body), result });
      if (state.loseSetupAck) {
        state.loseSetupAck = false;
        return { ...response(result), rawPayload: Buffer.from('{"message":') };
      }
      return response(result);
    }
    if (path === "/v1/condominiums" && method === "POST") {
      state.creations.push(body);
      state.bootstrapExists = true;
      return response(
        { ...context, condominium: { name: "FICTÍCIO. Novo condomínio", unitCount: 10 } },
        201
      );
    }
    if (path.endsWith("/context")) {
      assert.equal(path, `/v1/condominiums/${condominiumId}/context`);
      return response(
        state.revoked ? { message: "FICTÍCIO. Acesso revogado." } : context,
        state.revoked ? 403 : 200
      );
    }
    if (path.endsWith("/chats") && method === "GET")
      return response({ chats: state.chats, nextCursor: null });
    if (path.endsWith("/chats") && method === "POST") {
      const chat = {
        id: String(body.id),
        title: String(body.title),
        createdAt: fixedDate,
        updatedAt: fixedDate
      };
      state.chats.unshift(chat);
      return response(chat, 201);
    }
    if (path.endsWith("/setup-history") && method === "POST") {
      const id = path.split("/").at(-2)!;
      state.timeline.set(id, [...state.setup]);
      state.setup = [];
      return response({ durable: true });
    }
    if (path.endsWith("/messages"))
      return response(page(state.timeline.get(path.split("/").at(-2)!) ?? []));
    if (path.endsWith("/history"))
      return response({ entries: [], attachments: [], nextCursor: null });
    if (path.endsWith("/document-proposals")) return response({ proposals: [] });
    if (path.endsWith("/documents") && method === "GET")
      return response({
        documents:
          mode === "new"
            ? []
            : [
                {
                  documentId: "synthetic-site-document",
                  documentVersionId: "synthetic-site-version",
                  condominiumId,
                  title: "FICTICIO-site.pdf",
                  documentType: "other",
                  versionNumber: 1,
                  processingStatus: "ready",
                  validityStatus: "confirmed",
                  createdAt: fixedDate,
                  isFinancialStatement: false
                }
              ]
      });
    if (path.endsWith("/documents/synthetic-site-version/file")) {
      state.fileReads++;
      return {
        statusCode: 200,
        headers: { "content-type": "application/pdf", "cache-control": "private, no-store" },
        rawPayload: pdf
      };
    }
    if (path.endsWith("/feedback") && method === "GET")
      return response({ feedback: state.feedback.get(path.split("/").at(-2)!) ?? null });
    if (path.endsWith("/feedback") && method === "POST") {
      state.feedbackPosts.push(body);
      const saved = { ...body, feedbackId: "synthetic-feedback", durable: true };
      state.feedback.set(String(body.messageId), saved);
      return response(saved);
    }
    state.unexpected.push(`${method} ${path}`);
    return response({ message: "Rota não prevista no stub HTTP sintético." }, 501);
  };
  return {
    state,
    pdf,
    condominiumId,
    chatId,
    http: { inject: inject as unknown as FastifyInstance["inject"] }
  };
}
