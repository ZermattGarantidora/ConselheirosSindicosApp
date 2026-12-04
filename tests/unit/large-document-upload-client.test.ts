import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createLargeDocumentUploadSession,
  loadDocumentUploadCapabilities
} from "../../apps/web/large-document-upload.js";
import {
  chatFileMediaType,
  documentSelectionKey,
  selectDocumentFiles,
  sendDocumentBatch
} from "../../apps/web/document-upload-batch.js";
import {
  sendDocumentMessage,
  waitForDocumentProcessing
} from "../../apps/web/document-processing-request.js";
import { createDocumentBatchResponse } from "../../apps/web/document-batch-response.js";
import { isDocumentUploadNotice } from "../../apps/shared/conversation-intent.js";
import { DocumentCondominiumConfirmationRequiredError } from "../../apps/web/document-condominium-confirmation.js";
import {
  standardPdfUploadBytes,
  type DocumentUploadCapabilities
} from "../../apps/shared/large-document-upload.js";

const scope = {
  userId: "synthetic-user",
  condominiumId: "synthetic-condominium",
  chatId: "synthetic-chat"
};
const requestId = "fd13183a-6ae8-4bd9-a4e0-2041c2c70b45";
const upload = {
  documentId: "synthetic-document",
  documentVersionId: "synthetic-version",
  processingStatus: "uploaded"
};
const base = `/v1/condominiums/${scope.condominiumId}/documents`;
const capabilitiesUrl = `${base}/upload-capabilities`;
const receiptUrl = `${base}/uploads/${requestId}/receipt?chatId=${scope.chatId}`;
const capabilities = (): DocumentUploadCapabilities => ({
  version: 1,
  scope: { userId: scope.userId, condominiumId: scope.condominiumId },
  maximumPdfBytes: 160 * 1024 * 1024,
  maximumImageBytes: 10 * 1024 * 1024,
  maximumDocxBytes: 10 * 1024 * 1024,
  expiresAt: new Date(Date.now() + 30_000).toISOString(),
  largePdf: {
    status: "available",
    transport: "binary-stream",
    timeoutMs: 120_000,
    maximumActiveUploads: 1
  }
});
function file(content = "SYNTHETIC-A", size = standardPdfUploadBytes + 1): File {
  const value = new File([content], "Synthetic.pdf", {
    type: "application/pdf",
    lastModified: 1000
  });
  Object.defineProperty(value, "size", { value: size });
  return value;
}
function input(value = file(), signal = new AbortController().signal) {
  return {
    scope,
    file: value,
    title: value.name,
    documentType: "financial_statement",
    authMode: "real" as const,
    signal
  };
}
const receipt = (status: "confirmed" | "unconfirmed" = "confirmed") => ({
  requestId,
  scope,
  status,
  ...(status === "confirmed" ? { upload } : {})
});
afterEach(() => vi.restoreAllMocks());

describe("AC-8611/8623 — capacidade autenticada e default de seleção", () => {
  it("aceita somente o PDF grande autorizado sem ler bytes e mantém outros formatos em 10 MiB", () => {
    const pdf = file();
    const read = vi.spyOn(pdf, "arrayBuffer");
    const word = new File(["synthetic"], "Synthetic.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    });
    Object.defineProperty(word, "size", { value: 10 * 1024 * 1024 + 1 });
    const image = new File(["synthetic"], "Synthetic.png", { type: "image/png" });
    Object.defineProperty(image, "size", { value: 10 * 1024 * 1024 + 1 });
    expect(selectDocumentFiles([], [pdf]).files).toEqual([]);
    const result = selectDocumentFiles([], [pdf, word, image], {
      scope,
      capabilities: capabilities()
    });
    expect(result.files).toEqual([pdf]);
    expect(result.errors).toHaveLength(2);
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    [
      "outro usuário",
      (c: DocumentUploadCapabilities) => ({ ...c, scope: { ...scope, userId: "other" } })
    ],
    [
      "outro condomínio",
      (c: DocumentUploadCapabilities) => ({ ...c, scope: { ...scope, condominiumId: "other" } })
    ],
    [
      "expirada",
      (c: DocumentUploadCapabilities) => ({
        ...c,
        expiresAt: new Date(Date.now() - 1).toISOString()
      })
    ],
    [
      "TTL acima de 30s",
      (c: DocumentUploadCapabilities) => ({
        ...c,
        expiresAt: new Date(Date.now() + 31_000).toISOString()
      })
    ],
    [
      "desabilitada",
      (c: DocumentUploadCapabilities) => ({ ...c, largePdf: { status: "disabled" } })
    ],
    [
      "limite excessivo",
      (c: DocumentUploadCapabilities) => ({ ...c, maximumPdfBytes: 161 * 1024 * 1024 })
    ],
    [
      "limite fracionário",
      (c: DocumentUploadCapabilities) => ({ ...c, maximumPdfBytes: standardPdfUploadBytes + 0.5 })
    ]
  ] as const)("capacidade %s não eleva o default", (_name, mutate) => {
    const capability = mutate(capabilities()) as DocumentUploadCapabilities;
    const small = file("small", standardPdfUploadBytes);
    const result = selectDocumentFiles([small], [file()], { scope, capabilities: capability });
    expect(result.files).toEqual([small]);
    expect(result.errors).toEqual(["Synthetic.pdf: o limite é 25 MB."]);
  });

  it.each(["404", "network", "json", "wrong-scope"])(
    "falha %s da consulta conserva a negativa",
    async (failure) => {
      const request = vi.fn(async () => {
        if (failure === "network") throw new Error("synthetic-network");
        if (failure === "404") return new Response(null, { status: 404 });
        if (failure === "json") return new Response("{broken");
        return Response.json({ ...capabilities(), scope: { ...scope, userId: "other" } });
      });
      expect(await loadDocumentUploadCapabilities(request, { scope, headers: {} })).toBeUndefined();
    }
  );

  it("consulta sem cache e rejeita capacidade expirada entre seleção e POST", async () => {
    const selected = capabilities();
    expect(selectDocumentFiles([], [file()], { scope, capabilities: selected }).files).toHaveLength(
      1
    );
    const request = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.credentials).toBe("same-origin");
      expect(init?.cache).toBe("no-store");
      return Response.json({ ...selected, expiresAt: new Date(Date.now() - 1).toISOString() });
    });
    await expect(
      createLargeDocumentUploadSession(() => requestId).send(request, input())
    ).rejects.toThrow("25 MiB");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0]).toBe(capabilitiesUrl);
  });
});

describe("AC-8613/8617–8621 — identidade de envio grande", () => {
  it.each(["POST", "receipt"])(
    "RQ-8609 PT-BR: TypeError no %s conserva a operação e a confirmação posterior não repete POST",
    async (failedAt) => {
      const value = file();
      const session = createLargeDocumentUploadSession(() => requestId);
      let postCount = 0,
        receiptCount = 0;
      const request = vi.fn(async (url: string) => {
        if (url === capabilitiesUrl) return Response.json(capabilities());
        if (url === base) {
          postCount++;
          if (failedAt === "POST") throw new TypeError("Failed to fetch");
          throw new Error("synthetic-initial-unknown");
        }
        expect(url).toBe(receiptUrl);
        if (++receiptCount === 1 && failedAt === "receipt")
          throw new TypeError("NetworkError when attempting to fetch resource.");
        return Response.json(receipt());
      });
      const uncertain =
        "O recebimento do arquivo ainda não foi confirmado. Tente novamente para conferir o estado deste envio.";
      if (failedAt === "receipt")
        await expect(session.send(request, input(value))).rejects.toThrow(
          "synthetic-initial-unknown"
        );
      await expect(session.send(request, input(value))).rejects.toThrow(uncertain);
      expect(postCount).toBe(1);
      const confirmed = await session.send(request, input(value));
      expect(await confirmed.json()).toEqual(upload);
      expect(postCount).toBe(1);
      expect(receiptCount).toBe(failedAt === "receipt" ? 2 : 1);
    }
  );

  it.each([401, 403, 409, 413, 422])(
    "RQ-8609 PT-BR: HTTP%s mantém status/corpo específicos sem genérico de rede",
    async (status) => {
      const original = Response.json(
        { code: `synthetic-${status}`, message: `FICTÍCIO. Motivo específico ${status}.` },
        { status }
      );
      const request = vi.fn(async (url: string) => {
        if (url === capabilitiesUrl) return Response.json(capabilities());
        if (url.endsWith("/context"))
          return Response.json({
            condominiumId: scope.condominiumId,
            permissions: ["document:read"]
          });
        return original;
      });
      const response = await createLargeDocumentUploadSession(() => requestId).send(
        request,
        input()
      );
      expect(response).toBe(original);
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({
        code: `synthetic-${status}`,
        message: `FICTÍCIO. Motivo específico ${status}.`
      });
      expect(request.mock.calls.filter(([url]) => url === base)).toHaveLength(1);
    }
  );

  it("RQ-8609 PT-BR: AbortError continua distinto de falha nativa de rede", async () => {
    const abort = new DOMException("Synthetic cancellation", "AbortError");
    const request = vi.fn(async (url: string) => {
      if (url === capabilitiesUrl) return Response.json(capabilities());
      throw abort;
    });
    await expect(
      createLargeDocumentUploadSession(() => requestId).send(request, input())
    ).rejects.toBe(abort);
  });

  it.each([401, 403])(
    "RQ-8609 PT-BR: HTTP%s sobrevive à falha de rede na recuperação de contexto",
    async (status) => {
      const original = Response.json({ message: `FICTÍCIO. Acesso negado ${status}.` }, { status });
      const request = vi.fn(async (url: string) => {
        if (url === capabilitiesUrl) return Response.json(capabilities());
        if (url.endsWith("/context")) throw new TypeError("Failed to fetch");
        return original;
      });
      const response = await createLargeDocumentUploadSession(() => requestId).send(
        request,
        input()
      );
      expect(response).toBe(original);
      expect(await response.json()).toEqual({ message: `FICTÍCIO. Acesso negado ${status}.` });
      expect(request.mock.calls.filter(([url]) => url === base)).toHaveLength(1);
    }
  );

  it("envia File direto sem hash/cópia integral e com metadados e recibo capturados", async () => {
    const value = file();
    const read = vi
      .spyOn(value, "arrayBuffer")
      .mockRejectedValue(new Error("whole-read-forbidden"));
    const request = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === capabilitiesUrl) return Response.json(capabilities());
      expect(url).toBe(base);
      expect(init?.body).toBe(value);
      expect(init?.credentials).toBe("same-origin");
      const headers = new Headers(init?.headers);
      expect(headers.get("x-document-size")).toBe(String(value.size));
      expect(headers.get("x-chat-id")).toBe(scope.chatId);
      expect(headers.get("x-conversation-request-id")).toBe(requestId);
      expect(headers.get("content-type")).toBe("application/pdf");
      for (const forbidden of ["x-document-sha256", "x-document-policy", "x-document-approval"])
        expect(headers.has(forbidden)).toBe(false);
      return Response.json(upload, { status: 202 });
    });
    expect(
      (await createLargeDocumentUploadSession(() => requestId).send(request, input(value))).status
    ).toBe(202);
    expect(read).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("401 → contexto → POST conserva a chave e nunca muda o condomínio", async () => {
    const ids: (string | null)[] = [];
    const request = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === capabilitiesUrl) return Response.json(capabilities());
      if (url.endsWith("/context"))
        return Response.json({
          condominiumId: scope.condominiumId,
          permissions: ["document:upload"]
        });
      expect(url).toBe(base);
      ids.push(new Headers(init?.headers).get("x-conversation-request-id"));
      return ids.length === 1
        ? new Response(null, { status: 401 })
        : Response.json(upload, { status: 202 });
    });
    await createLargeDocumentUploadSession(() => requestId).send(request, input());
    expect(ids).toEqual([requestId, requestId]);
  });

  it("422 de integridade não dispara recuperação de autorização", async () => {
    const request = vi.fn(async (url: string) =>
      url === capabilitiesUrl ? Response.json(capabilities()) : new Response(null, { status: 422 })
    );
    expect(
      (await createLargeDocumentUploadSession(() => requestId).send(request, input())).status
    ).toBe(422);
    expect(request.mock.calls.map(([url]) => url)).toEqual([capabilitiesUrl, base]);
  });

  it("uma ação explícita após confirmação inicia outra identidade; desenvolvimento conserva sua autenticação", async () => {
    const session = createLargeDocumentUploadSession();
    const ids: (string | null)[] = [];
    const request = vi.fn(async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("x-development-user-id")).toBe(scope.userId);
      if (url === capabilitiesUrl) return Response.json(capabilities());
      ids.push(headers.get("x-conversation-request-id"));
      return Response.json(upload, { status: 202 });
    });
    const action = {
      ...input(),
      authMode: "development" as const,
      developmentUserId: scope.userId
    };
    await session.send(request, action);
    await session.send(request, { ...action, file: file() });
    expect(ids).toHaveLength(2);
    expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f-]{27}$/u);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it.each(["network", "invalid-json", "incomplete-json"])(
    "ACK %s mantém recibo e reconcilia o mesmo File antes de reenviar",
    async (failure) => {
      const value = file();
      const session = createLargeDocumentUploadSession(() => requestId);
      const request = vi.fn(async (url: string) => {
        if (url === capabilitiesUrl) return Response.json(capabilities());
        if (url === receiptUrl) return Response.json(receipt());
        if (failure === "network") throw new Error("synthetic-lost-ack");
        return failure === "invalid-json"
          ? new Response("{broken", { status: 202 })
          : Response.json({ processingStatus: "uploaded" }, { status: 202 });
      });
      await expect(session.send(request, input(value))).rejects.toThrow();
      const recovered = await session.send(request, input(value));
      expect(await recovered.json()).toEqual(upload);
      expect(request.mock.calls.map(([url]) => url)).toEqual([capabilitiesUrl, base, receiptUrl]);
    }
  );

  it("receipt unconfirmed não equivale a ausência: retry explícito repete o mesmo ID", async () => {
    const value = file();
    const session = createLargeDocumentUploadSession(() => requestId);
    let posts = 0;
    const ids: (string | null)[] = [];
    const request = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === capabilitiesUrl) return Response.json(capabilities());
      if (url === receiptUrl) return Response.json(receipt("unconfirmed"), { status: 202 });
      ids.push(new Headers(init?.headers).get("x-conversation-request-id"));
      if (++posts === 1) throw new Error("lost-ack");
      return Response.json(upload, { status: 202 });
    });
    await expect(session.send(request, input(value))).rejects.toThrow();
    await session.send(request, input(value));
    expect(ids).toEqual([requestId, requestId]);
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      capabilitiesUrl,
      base,
      receiptUrl,
      capabilitiesUrl,
      base
    ]);
  });

  it("File novo com metadata igual e bytes distintos exige POST com a mesma chave, sem reutilizar sucesso anterior", async () => {
    const first = file("SYNTHETIC-A");
    const replacement = file("SYNTHETIC-B");
    const selected = selectDocumentFiles([first], [replacement], {
      scope,
      capabilities: capabilities()
    });
    expect(selected.files).toHaveLength(1);
    expect(selected.files[0]).toBe(replacement);
    const session = createLargeDocumentUploadSession(() => requestId);
    const ids: (string | null)[] = [];
    const request = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === capabilitiesUrl) return Response.json(capabilities());
      if (url === receiptUrl) return Response.json(receipt());
      ids.push(new Headers(init?.headers).get("x-conversation-request-id"));
      if (ids.length === 1) throw new Error("lost-ack");
      expect(init?.body).toBe(replacement);
      return Response.json(
        { message: "Identidade reutilizada com outro conteúdo." },
        { status: 409 }
      );
    });
    await expect(session.send(request, input(first))).rejects.toThrow();
    expect((await session.send(request, input(selected.files[0]!))).status).toBe(409);
    expect(ids).toEqual([requestId, requestId]);
  });

  it.each(["actor", "tenant", "chat", "request-id", "http-status", "network"])(
    "receipt inválido %s bloqueia novo POST e mantém operação",
    async (failure) => {
      const session = createLargeDocumentUploadSession(() => requestId);
      const value = file();
      let posts = 0;
      const request = vi.fn(async (url: string) => {
        if (url === capabilitiesUrl) return Response.json(capabilities());
        if (url === base) {
          posts++;
          throw new Error("lost-ack");
        }
        if (failure === "network") throw new Error("offline");
        const body = receipt();
        const result =
          failure === "request-id"
            ? { ...body, requestId: "other" }
            : failure === "actor"
              ? { ...body, scope: { ...scope, userId: "other" } }
              : failure === "tenant"
                ? { ...body, scope: { ...scope, condominiumId: "other" } }
                : failure === "chat"
                  ? { ...body, scope: { ...scope, chatId: "other" } }
                  : body;
        return Response.json(result, { status: failure === "http-status" ? 202 : 200 });
      });
      await expect(session.send(request, input(value))).rejects.toThrow();
      await expect(session.send(request, input(value))).rejects.toThrow();
      expect(posts).toBe(1);
    }
  );

  it("cancelamento antes do envio não faz I/O; cancelamento após commit conserva reconciliação", async () => {
    const session = createLargeDocumentUploadSession(() => requestId);
    const controller = new AbortController();
    controller.abort();
    const empty = vi.fn();
    await expect(session.send(empty, input(file(), controller.signal))).rejects.toThrow();
    expect(empty).not.toHaveBeenCalled();
    const value = file();
    const during = new AbortController();
    const request = vi.fn(async (url: string) => {
      if (url === capabilitiesUrl) return Response.json(capabilities());
      if (url === receiptUrl) return Response.json(receipt());
      during.abort();
      return Response.json(upload, { status: 202 });
    });
    await expect(session.send(request, input(value, during.signal))).rejects.toThrow();
    await session.send(request, input(value));
    expect(request.mock.calls.map(([url]) => url)).toEqual([capabilitiesUrl, base, receiptUrl]);
  });

  it("recebido com needs_review conserva a pergunta e nunca chama /questions", async () => {
    const ask = vi.fn();
    const request = vi.fn(async (url: string) =>
      url === capabilitiesUrl
        ? Response.json(capabilities())
        : Response.json(upload, { status: 202 })
    );
    await expect(
      sendDocumentMessage({
        message: "Compare este documento.",
        receive: async () => {
          await createLargeDocumentUploadSession(() => requestId).send(request, input());
        },
        waitUntilProcessed: async () => "needs_review",
        ask
      })
    ).rejects.toThrow("precisa de revisão");
    expect(ask).not.toHaveBeenCalled();
    expect(request.mock.calls.some(([url]) => url.endsWith("/questions"))).toBe(false);
  });
});

async function wrapperHarness(
  setupStage = "complete",
  setupNavigationMode = "existing-conversation"
) {
  const source = await readFile("apps/web/App.tsx", "utf8");
  const setupExpression = source.match(/const setupInProgress = ([^;]+);/u)?.[1];
  expect(setupExpression).toBeTruthy();
  const setupInProgress = new Function(
    "setupStage",
    "setupNavigationMode",
    `return (${setupExpression});`
  )(setupStage, setupNavigationMode) as boolean;
  const start = source.indexOf("  async function conversationFetch(");
  const end = source.indexOf("\n  useEffect(", start);
  expect(start).toBeGreaterThan(0);
  const compiled = ts.transpileModule(`export ${source.slice(start, end).trim()}`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const pendingReceipts = { current: new Map<string, string>() };
  const requests: RequestInit[] = [];
  const transport = vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (init) requests.push(init);
    return Response.json({ processingStatus: "uploaded" }, { status: 202 });
  });
  const exported: { conversationFetch?: typeof fetch } = {};
  new Function(
    "exports",
    "fetch",
    "context",
    "activeChatId",
    "setupStage",
    "setupInProgress",
    "setupSession",
    "pendingReceipts",
    "timelineScope",
    "setTimelineRevision",
    "crypto",
    "isAnswerPayload",
    "isDocumentSnapshot",
    "standardPdfUploadBytes",
    compiled
  )(
    exported,
    transport,
    scope,
    scope.chatId,
    setupStage,
    setupInProgress,
    { current: undefined },
    pendingReceipts,
    "synthetic-scope",
    () => {},
    webcrypto,
    () => false,
    () => false,
    standardPdfUploadBytes
  );
  return {
    request: exported.conversationFetch!,
    pendingReceipts,
    transport,
    requests,
    setupInProgress
  };
}

describe("AC-8613/8623 — wrapper de conversa real", () => {
  it.each([
    { stage: "complete", mode: "setup", setup: false },
    { stage: "condominium_count", mode: "existing-conversation", setup: false },
    { stage: "condominium_count", mode: "setup", setup: true }
  ])(
    "escopo da conversa corresponde a $stage/$mode sem mascarar setup",
    async ({ stage, mode, setup }) => {
      const h = await wrapperHarness(stage, mode);
      expect(h.setupInProgress).toBe(setup);
      await h.request("/v1/chat/setup-message", {
        method: "POST",
        body: JSON.stringify({ stage: "condominium_name" })
      });
      expect(h.requests).toHaveLength(1);
      const headers = new Headers(h.requests[0]?.headers);
      expect(headers.get("x-conversation-condominium-id")).toBe(setup ? null : scope.condominiumId);
      expect(headers.get("x-conversation-chat-id")).toBe(setup ? null : scope.chatId);
    }
  );

  it("Blob grande não lê arrayBuffer nem calcula hash, conserva File e chave explícita em perda de corpo", async () => {
    const h = await wrapperHarness();
    const value = file();
    const read = vi
      .spyOn(value, "arrayBuffer")
      .mockRejectedValue(new Error("whole-read-forbidden"));
    const init = {
      method: "POST",
      body: value,
      headers: { "x-conversation-request-id": requestId, "x-document-size": String(value.size) }
    };
    await h.request(base, init);
    await h.request(base, init);
    expect(read).not.toHaveBeenCalled();
    expect(h.pendingReceipts.current.size).toBe(1);
    for (const call of h.transport.mock.calls as unknown as [unknown, RequestInit][]) {
      expect(call[1].body).toBe(value);
      expect(new Headers(call[1].headers).get("x-conversation-request-id")).toBe(requestId);
    }
  });

  it("Blob grande sem identidade ou tamanho corretos é bloqueado antes de qualquer leitura/envio", async () => {
    const h = await wrapperHarness();
    const value = file();
    const read = vi.spyOn(value, "arrayBuffer");
    await expect(h.request(base, { method: "POST", body: value })).rejects.toThrow("identidade");
    await expect(
      h.request(base, {
        method: "POST",
        body: value,
        headers: { "x-conversation-request-id": requestId, "x-document-size": "1" }
      })
    ).rejects.toThrow("identidade");
    expect(read).not.toHaveBeenCalled();
    expect(h.transport).not.toHaveBeenCalled();
  });

  it("Blob pequeno mantém hash e recibo atuais", async () => {
    const h = await wrapperHarness();
    const value = new Blob(["%PDF-synthetic"]);
    const read = vi.spyOn(value, "arrayBuffer");
    await h.request(base, { method: "POST", body: value });
    expect(read).toHaveBeenCalledOnce();
    expect(h.transport).toHaveBeenCalledOnce();
    expect(h.pendingReceipts.current.size).toBe(1);
  });
});

async function selectionHarness() {
  const source = await readFile("apps/web/App.tsx", "utf8");
  const start = source.indexOf("  function selectChatDocuments(");
  const end = source.indexOf("\n  function chooseAttachment(", start);
  expect(start).toBeGreaterThan(0);
  const compiled = ts.transpileModule(`export ${source.slice(start, end).trim()}`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const state = { files: [] as readonly File[], message: "", error: false, checking: 0 };
  const currentScope = { current: { identity: "visit-A" } };
  const pending: Array<(response: Response) => void> = [];
  const request = vi.fn(() => new Promise<Response>((resolve) => pending.push(resolve)));
  const exported: { selectChatDocuments?: (files: readonly File[]) => void } = {};
  new Function(
    "exports",
    "documentConversationScope",
    "context",
    "developmentIdentity",
    "selectDocumentFiles",
    "setPendingChatDocuments",
    "setChatDocumentMessage",
    "setChatDocumentMessageIsError",
    "chatFileMediaType",
    "standardPdfUploadBytes",
    "setDocumentSelectionPending",
    "loadDocumentUploadCapabilities",
    "fetch",
    "requestHeaders",
    "authMode",
    "documentSelectionIntents",
    "documentSelectionKey",
    compiled
  )(
    exported,
    currentScope,
    scope,
    { userId: scope.userId },
    selectDocumentFiles,
    (update: (current: readonly File[]) => readonly File[]) => {
      state.files = update(state.files);
    },
    (message: string) => {
      state.message = message;
    },
    (error: boolean) => {
      state.error = error;
    },
    (value: File) => value.type,
    standardPdfUploadBytes,
    (update: (count: number) => number) => {
      state.checking = update(state.checking);
    },
    loadDocumentUploadCapabilities,
    request,
    () => ({}),
    "real",
    { current: { latest: 0, files: new Map<string, number>() } },
    documentSelectionKey
  );
  return { select: exported.selectChatDocuments!, state, currentScope, pending, request };
}

describe("AC-8611/8621 — seleção assíncrona real sem envio prematuro", () => {
  it.each(["available", "denied"])(
    "AC-8618: resposta antiga %s não substitui a última intenção do mesmo arquivo nem seus avisos",
    async (olderResult) => {
      const h = await selectionHarness();
      const first = file("SYNTHETIC-A");
      const latest = file("SYNTHETIC-B");
      h.select([first]);
      h.select([latest]);
      h.pending[1]!(Response.json(capabilities()));
      await vi.waitFor(() => expect(h.state.files).toEqual([latest]));
      h.pending[0]!(
        olderResult === "available"
          ? Response.json(capabilities())
          : new Response(null, { status: 403 })
      );
      await vi.waitFor(() => expect(h.state.checking).toBe(0));
      expect(h.state.files).toHaveLength(1);
      expect(h.state.files[0]).toBe(latest);
      expect(h.state.message).toBe("");
      expect(h.state.error).toBe(false);
    }
  );

  it("uma seleção antiga de chave distinta ainda é fundida sem apagar o erro da escolha posterior", async () => {
    const h = await selectionHarness();
    const first = file();
    const latest = file();
    Object.defineProperty(latest, "name", { value: "Another.pdf" });
    h.select([first]);
    h.select([latest]);
    h.pending[1]!(new Response(null, { status: 403 }));
    await vi.waitFor(() => expect(h.state.error).toBe(true));
    const latestError = h.state.message;
    h.pending[0]!(Response.json(capabilities()));
    await vi.waitFor(() => expect(h.state.checking).toBe(0));
    expect(h.state.files).toEqual([first]);
    expect(h.state.message).toBe(latestError);
    expect(h.state.message).toContain("Another.pdf");
    expect(h.state.error).toBe(true);
  });

  it("confere limite antes de aceitar grande e preserva seleções simultâneas resolvidas fora de ordem", async () => {
    const h = await selectionHarness();
    const first = file();
    const second = file();
    Object.defineProperty(second, "name", { value: "Another.pdf" });
    h.select([first]);
    h.select([second]);
    expect(h.state.checking).toBe(2);
    expect(h.state.files).toEqual([]);
    h.pending[1]!(Response.json(capabilities()));
    await vi.waitFor(() => expect(h.state.files).toEqual([second]));
    h.pending[0]!(Response.json(capabilities()));
    await vi.waitFor(() => expect(h.state.checking).toBe(0));
    expect(h.state.files).toEqual([second, first]);
    expect(h.request.mock.calls).toHaveLength(2);
  });

  it("capacidade negada não perde os pequenos ou seleção anterior", async () => {
    const h = await selectionHarness();
    const first = file("small", 10);
    h.select([first]);
    expect(h.state.files).toEqual([first]);
    expect(h.request).not.toHaveBeenCalled();
    h.select([file()]);
    h.pending[0]!(new Response(null, { status: 403 }));
    await vi.waitFor(() => expect(h.state.checking).toBe(0));
    expect(h.state.files).toEqual([first]);
    expect(h.state.error).toBe(true);
    expect(h.state.message).toContain("25 MB");
  });

  it("resultado tardio de outra visita não modifica seleção nem contador novo", async () => {
    const h = await selectionHarness();
    h.select([file()]);
    h.currentScope.current = { identity: "visit-B" };
    h.state.checking = 0; // efeito de troca de contexto da aplicação
    h.pending[0]!(Response.json(capabilities()));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(h.state.files).toEqual([]);
    expect(h.state.message).toBe("");
    expect(h.state.checking).toBe(0);
  });

  it("seta durante validação do limite não envia pergunta sem o anexo", async () => {
    const source = await readFile("apps/web/App.tsx", "utf8");
    const start = source.indexOf("  function sendComposer(");
    const end = source.indexOf("\n  function handleComposerKeyDown(", start);
    const compiled = ts.transpileModule(`export ${source.slice(start, end).trim()}`, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText;
    const exported: { sendComposer?: () => void } = {};
    const sending = { current: false };
    new Function(
      "exports",
      "composerSending",
      "busy",
      "chatDocumentUploading",
      "documentSelectionPending",
      compiled
    )(exported, sending, false, false, 1);
    expect(() => exported.sendComposer!()).not.toThrow();
    expect(sending.current).toBe(false);
  });
});

it.each(["", "Novo rascunho."])(
  "AC-8620/8621: cancelar após recepção conserva original, cancela fila e preserva texto atual=%s",
  async (newDraft) => {
    const source = await readFile("apps/web/App.tsx", "utf8");
    const start = source.indexOf("  async function addChatDocuments(");
    const end = source.indexOf("\n  async function confirmPendingDocument(", start);
    expect(start).toBeGreaterThan(0);
    const compiled = ts.transpileModule(`export ${source.slice(start, end).trim()}`, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText;
    const first = file("one", 100),
      second = file("two", 101);
    const state = {
      question: "Pergunta original.",
      submitted: "",
      sending: false,
      progress: [] as {
        id: string;
        name: string;
        phase: string;
        document?: unknown;
        error?: string;
      }[],
      pending: [first, second] as readonly File[]
    };
    const cancellation: { current: AbortController | undefined } = { current: undefined };
    const ask = vi.fn();
    const transport = vi.fn();
    const receive = vi.fn(async () => {
      cancellation.current!.abort();
      state.question = newDraft;
      return Response.json(upload, { status: 202 });
    });
    const updateQuestion = (value: string | ((current: string) => string)) => {
      state.question = typeof value === "function" ? value(state.question) : value;
    };
    const bindings = {
      context: scope,
      authMode: "real",
      question: state.question,
      submittedQuestion: "",
      documentUploadProgress: state.progress,
      documentConversationScope: { current: { identity: "origin" } },
      documentUploadCancellation: cancellation,
      isDocumentUploadNotice,
      crypto: webcrypto,
      preserveActiveTurn: () => {},
      setSubmittedQuestion: (value: string) => {
        state.submitted = value;
      },
      setQuestion: updateQuestion,
      setConversationError: () => {},
      setChatDocumentUploading: (value: boolean) => {
        state.sending = value;
      },
      setDocumentUploadProgress: (
        update: (value: typeof state.progress) => typeof state.progress
      ) => {
        state.progress = update(state.progress);
      },
      setChatDocumentMessage: () => {},
      setChatDocumentMessageIsError: () => {},
      ensureActiveChatSaved: async () => scope.chatId,
      buildConversationTitle: () => "Synthetic",
      createDocumentBatchResponse,
      sendDocumentBatch,
      chatFileMediaType,
      sendDocumentMessage,
      standardPdfUploadBytes,
      largePdfUploadTimeoutMs: 120_000,
      developmentIdentity: { userId: scope.userId },
      largeDocumentUploads: {},
      requestDocumentUploadWithAuthorizationRecovery: receive,
      conversationFetch: transport,
      inferDocumentType: () => "other",
      readMessage: async () => "Synthetic-error",
      setChats: () => {},
      setPendingChatDocuments: (update: (value: readonly File[]) => readonly File[]) => {
        state.pending = update(state.pending);
      },
      setDocumentsRevision: () => {},
      waitForDocumentProcessing,
      fetch: transport,
      requestHeaders: () => ({}),
      DocumentCondominiumConfirmationRequiredError,
      askQuestion: ask,
      requestDocumentBatchSummary: vi.fn(),
      setDocumentConversationMessages: vi.fn(),
      setPendingCondominiumConfirmations: vi.fn()
    };
    const exported: { addChatDocuments?: (files: readonly File[]) => Promise<void> } = {};
    new Function("exports", ...Object.keys(bindings), compiled)(
      exported,
      ...Object.values(bindings)
    );
    await exported.addChatDocuments!([first, second]);
    expect(receive).toHaveBeenCalledOnce();
    expect(state.progress).toHaveLength(2);
    expect(state.progress[0]).toMatchObject({
      phase: "failed",
      document: { documentVersionId: upload.documentVersionId }
    });
    expect(state.progress[0]?.error).toContain("pode ter sido recebido");
    expect(state.progress[1]).toMatchObject({
      phase: "failed",
      error: "Envio interrompido antes de iniciar este arquivo."
    });
    expect(state.pending).toEqual([second]);
    expect(state.question).toBe(newDraft || "Pergunta original.");
    expect(state.submitted).toBe("Pergunta original.");
    expect(state.sending).toBe(false);
    expect(ask).not.toHaveBeenCalled();
    expect(bindings.requestDocumentBatchSummary).not.toHaveBeenCalled();
    expect(cancellation.current).toBeUndefined();
  }
);
