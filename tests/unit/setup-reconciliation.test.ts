import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { createEmptyChat, openChatSession, startNewChat } from "../../apps/web/chat-session.js";
import { recoverSetup } from "../../apps/web/conversation-timeline.js";

const source = readFileSync("apps/web/App.tsx", "utf8");
const boundaries = {
  switchCondominium: [
    "  async function switchCondominium(",
    "\n  async function requestSetupMessage("
  ],
  resumeSetup: ["  async function resumeSetup(", "\n  async function bindSetupHistory("],
  startCondominiumConversation: [
    "  async function startCondominiumConversation(",
    "\n  function appendSetupMessage("
  ],
  advanceSetup: ["  async function advanceSetup(", "\n  function selectChatDocuments("],
  createChat: ["  async function createChat(", "\n  async function selectChat("],
  sendComposer: ["  function sendComposer(", "\n  function handleComposerKeyDown("]
} as const;
type Action = keyof typeof boundaries;
function action(name: Action, bindings: Record<string, unknown>) {
  const [first, last] = boundaries[name];
  const start = source.indexOf(first),
    end = source.indexOf(last, start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  const code = ts.transpileModule(`export ${source.slice(start, end).trim()}`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const exported: Record<string, (...args: unknown[]) => unknown> = {};
  new Function("exports", ...Object.keys(bindings), code)(exported, ...Object.values(bindings));
  return exported[name]!;
}
function setupEntry(stage = "condominium_count", createdContext = false) {
  return {
    id: "fictitious-setup-entry",
    sequence: 1,
    createdAt: "2026-12-03T12:00:00.000Z",
    messages: [
      { id: "fictitious-message", role: "assistant", text: "Configuração fictícia pendente." }
    ],
    metadata: {
      setup: {
        stage,
        managerName: "Pessoa fictícia",
        condominiumName: "Rascunho preservado",
        condominiumCount: 2,
        condominiumIndex: 1
      },
      ...(createdContext ? { createdContext: { condominiumId: "fictitious-existing-A" } } : {})
    }
  };
}
function harness(stage = "condominium_count") {
  const journal = [setupEntry(stage)];
  const originalJournal = structuredClone(journal);
  const state = {
    stage,
    mode: "setup",
    busy: false,
    entryPending: false,
    loading: false,
    uploading: false,
    documentSelectionPending: 0,
    context: undefined as undefined | { condominiumId: string },
    chats: [] as unknown[],
    activeChatId: undefined as string | undefined,
    setupChatId: undefined as string | undefined,
    messages: structuredClone(journal[0]!.messages) as unknown[],
    count: 2,
    index: 1,
    condominiumName: "Rascunho preservado",
    managerName: "Pessoa fictícia",
    error: "",
    entered: false
  };
  const requests: { url: string; method: string | undefined }[] = [];
  const transport = vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    requests.push({ url, method: init?.method });
    if (url.endsWith("/context"))
      return Response.json({
        condominiumId: url.split("/")[3],
        role: "manager",
        permissions: ["document:read", "document:upload", "question:ask"]
      });
    if (url.endsWith("/chats"))
      return Response.json({
        chats: [{ id: `saved-${url.split("/")[3]}`, title: "Histórico fictício" }],
        nextCursor: null
      });
    throw Error("Ação externa inesperada no fixture.");
  });
  const bind = vi.fn(async () => undefined),
    message = vi.fn(async () => "Fala fictícia que não deve ser criada na retomada.");
  const ask = vi.fn(async () => undefined),
    advance = vi.fn(async () => undefined);
  const setupSession = { current: undefined as string | undefined };
  const isSetupActive = () => {
    const expression =
      source.match(/const setupInProgress = ([^;]+);/u)?.[1] ?? 'setupStage !== "complete"';
    return new Function("setupStage", "setupNavigationMode", `return (${expression});`)(
      state.stage,
      state.mode
    ) as boolean;
  };
  const bindings = () => ({
    authMode: "real",
    busy: state.busy,
    entryPending: state.entryPending,
    condominiumsPending: state.loading,
    chatDocumentUploading: state.uploading,
    documentSelectionPending: state.documentSelectionPending,
    setupStage: state.stage,
    setupNavigationMode: state.mode,
    setupInProgress: isSetupActive(),
    setupManagerName: state.managerName,
    context: state.context,
    setupSession,
    developmentIdentity: { userId: "fictitious-user" },
    conversationFetch: transport,
    fetch: transport,
    requestHeaders: () => ({}),
    openChatSession,
    createEmptyChat: () => createEmptyChat(() => "fictitious-new-chat"),
    startNewChat,
    saveChat: vi.fn(async () => ({ id: "fictitious-new-chat" })),
    readMessage: async () => "Acesso não autorizado.",
    preserveActiveTurn: vi.fn(),
    setBusy: (value: boolean) => {
      state.busy = value;
    },
    setCondominiumsPending: (value: boolean) => {
      state.loading = value;
    },
    setCondominiumsError: (value: string) => {
      state.error = value;
    },
    setContext: (value: typeof state.context) => {
      state.context = value;
    },
    setChats: (value: unknown[] | ((previous: unknown[]) => unknown[])) => {
      state.chats = typeof value === "function" ? value(state.chats) : value;
    },
    setActiveChatId: (value: string | undefined) => {
      state.activeChatId = value;
    },
    setSidebarCondominiumId: vi.fn(),
    setSetupMessages: (value: unknown[]) => {
      state.messages = value;
    },
    setSetupChatId: (value: string | undefined) => {
      state.setupChatId = value;
    },
    setQuestion: vi.fn(),
    setConversationError: (value: string) => {
      state.error = value;
    },
    setAttachmentMenuOpen: vi.fn(),
    setDocumentCatalog: vi.fn(),
    setDocumentLibraryOpen: vi.fn(),
    setAccountMenuOpen: vi.fn(),
    setSidebarOpen: vi.fn(),
    setSetupNavigationMode: (value: string) => {
      state.mode = value;
    },
    loadTimeline: vi.fn(async () => ({
      entries: structuredClone(journal),
      setupSessionId: "fictitious-setup-session",
      nextCursor: null
    })),
    mergeTimeline: vi.fn(),
    recoverSetup,
    setSetupManagerName: (value: string) => {
      state.managerName = value;
    },
    setSetupCondominiumName: (value: string) => {
      state.condominiumName = value;
    },
    setSetupCondominiumTotal: (value: number) => {
      state.count = value;
    },
    setSetupCondominiumIndex: (value: number) => {
      state.index = value;
    },
    setSetupStage: (value: string) => {
      state.stage = value;
    },
    setEntered: (value: boolean) => {
      state.entered = value;
    },
    bindSetupHistory: bind,
    requestSetupMessage: message,
    requestSetupTurn: vi.fn(async () => ({
      update: { field: "manager_name", value: "Pessoa fictícia" },
      message: "Quantos condomínios você administra?"
    })),
    appendSetupMessage: vi.fn(),
    composerSending: { current: false },
    pendingChatDocuments: [],
    pendingCondominiumConfirmation: undefined,
    question: "Pergunta fictícia.",
    advanceSetup: advance,
    askQuestion: ask
  });
  return {
    state,
    journal,
    originalJournal,
    requests,
    transport,
    bind,
    message,
    ask,
    advance,
    isSetupActive,
    run: (name: Action, ...args: unknown[]) => action(name, bindings())(...args)
  };
}

describe("RQ-2706/RQ-4407 — acesso explícito sem concluir cadastro", () => {
  it.each(["setup", "existing-conversation"])(
    "seleção de arquivo pendente impede envio em %s e libera o caminho correto ao terminar",
    async (mode) => {
      const h = harness();
      if (mode === "existing-conversation")
        await h.run("switchCondominium", { condominiumId: "fictitious-existing-A" });
      h.state.documentSelectionPending = 1;
      const requestsBefore = structuredClone(h.requests);
      h.run("sendComposer");
      expect(h.ask).not.toHaveBeenCalled();
      expect(h.advance).not.toHaveBeenCalled();
      expect(h.requests).toEqual(requestsBefore);
      h.state.documentSelectionPending = 0;
      h.run("sendComposer");
      expect(h.ask).toHaveBeenCalledTimes(mode === "existing-conversation" ? 1 : 0);
      expect(h.advance).toHaveBeenCalledTimes(mode === "setup" ? 1 : 0);
    }
  );

  it("AC-2708: escolhe membership com journal inicial pendente usando somente GET contexto/chats", async () => {
    const h = harness();
    await h.run("switchCondominium", { condominiumId: "fictitious-existing-A" });
    expect(h.requests.map((r) => r.url)).toEqual([
      "/v1/condominiums/fictitious-existing-A/context",
      "/v1/condominiums/fictitious-existing-A/chats"
    ]);
    expect(h.requests.every((r) => r.method === undefined || r.method === "GET")).toBe(true);
    expect(h.state.context?.condominiumId).toBe("fictitious-existing-A");
    expect(h.state.stage).toBe("condominium_count");
    expect(h.state.mode).toBe("existing-conversation");
    expect(h.state.messages).toEqual(h.originalJournal[0]!.messages);
    expect(h.journal).toEqual(h.originalJournal);
    expect(h.bind).not.toHaveBeenCalled();
    expect(h.message).not.toHaveBeenCalled();
    h.run("sendComposer");
    expect(h.ask).toHaveBeenCalledOnce();
    expect(h.advance).not.toHaveBeenCalled();
  });
  it.each(["busy", "entryPending", "loading", "uploading"] as const)(
    "AC-4410: %s bloqueia troca sem I/O",
    async (field) => {
      const h = harness("complete");
      h.state[field] = true;
      await h.run("switchCondominium", { condominiumId: "fictitious-existing-A" });
      expect(h.transport).not.toHaveBeenCalled();
      expect(h.state.mode).toBe("setup");
    }
  );
  it("AC-2708: revogação não troca contexto/chats ou setup", async () => {
    const h = harness();
    h.state.context = { condominiumId: "fictitious-old" };
    h.state.chats = [{ id: "fictitious-old-chat" }];
    h.transport.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await h.run("switchCondominium", { condominiumId: "fictitious-existing-A" });
    expect(h.state.context.condominiumId).toBe("fictitious-old");
    expect(h.state.chats).toEqual([{ id: "fictitious-old-chat" }]);
    expect(h.state.error).toBe("Acesso não autorizado.");
    expect(h.state.mode).toBe("setup");
    expect(h.journal).toEqual(h.originalJournal);
  });
  it("AC-4410: falha na lista de chats não confirma troca", async () => {
    const h = harness();
    h.transport
      .mockResolvedValueOnce(Response.json({ condominiumId: "fictitious-existing-A" }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    await h.run("switchCondominium", { condominiumId: "fictitious-existing-A" });
    expect(h.state.context).toBeUndefined();
    expect(h.state.mode).toBe("setup");
    expect(h.state.error).toContain("conversas anteriores");
    expect(h.bind).not.toHaveBeenCalled();
  });
  it("AC-4410: dois contextos mantêm listas separadas sem reassociar journal", async () => {
    const h = harness();
    await h.run("switchCondominium", { condominiumId: "fictitious-existing-A" });
    await h.run("switchCondominium", { condominiumId: "fictitious-existing-B" });
    expect(h.state.context?.condominiumId).toBe("fictitious-existing-B");
    expect(h.state.chats).toContainEqual(
      expect.objectContaining({ id: "saved-fictitious-existing-B" })
    );
    expect(h.state.chats).not.toContainEqual(
      expect.objectContaining({ id: "saved-fictitious-existing-A" })
    );
    expect(h.journal).toEqual(h.originalJournal);
    expect(h.bind).not.toHaveBeenCalled();
  });
  it("AC-2709: voltar à configuração preservada não gera novo create_another", async () => {
    const h = harness("unit_count");
    h.state.mode = "existing-conversation";
    await h.run("startCondominiumConversation");
    expect(h.state.stage).toBe("unit_count");
    expect(h.state.mode).toBe("setup");
    expect(h.state.condominiumName).toBe("Rascunho preservado");
    expect(h.state.count).toBe(2);
    expect(h.message).not.toHaveBeenCalled();
    expect(h.bind).not.toHaveBeenCalled();
    expect(h.journal).toEqual(h.originalJournal);
  });
  it("AC-2709: continuar nome pendente não usa o contexto escolhido para concluir ou vincular setup", async () => {
    const h = harness("manager_name");
    await h.run("switchCondominium", { condominiumId: "fictitious-existing-A" });
    expect(h.state.context?.condominiumId).toBe("fictitious-existing-A");
    await h.run("startCondominiumConversation");
    expect(h.state.context).toBeUndefined();
    expect(h.state.activeChatId).toBeUndefined();
    expect(h.state.chats).toEqual([]);
    expect(h.state.stage).toBe("manager_name");
    expect(h.state.mode).toBe("setup");
    expect(h.requests).toHaveLength(2);
    expect(h.bind).not.toHaveBeenCalled();
    expect(h.message).not.toHaveBeenCalled();
    expect(h.journal).toEqual(h.originalJournal);
    await h.run("advanceSetup", "Pessoa fictícia");
    expect(h.state.stage).toBe("condominium_count");
    expect(h.bind).not.toHaveBeenCalled();
    await h.run("switchCondominium", { condominiumId: "fictitious-existing-A" });
    expect(h.state.chats).toContainEqual(
      expect.objectContaining({ id: "saved-fictitious-existing-A" })
    );
    expect(h.requests).toHaveLength(4);
  });
  it("AC-2709: reentrada de adicionar outro retoma journal, não bootstrap/bind", async () => {
    const h = harness();
    h.state.mode = "existing-conversation";
    h.journal[0]!.metadata.setup.stage = "create_another";
    await h.run(
      "resumeSetup",
      { userId: "fictitious-user" },
      { condominiumId: "fictitious-existing-A" }
    );
    expect(h.state.stage).toBe("condominium_name");
    expect(h.state.mode).toBe("setup");
    expect(h.transport).not.toHaveBeenCalled();
    expect(h.bind).not.toHaveBeenCalled();
    expect(h.state.entered).toBe(true);
    expect(h.state.context).toBeUndefined();
  });
  it("AC-2710: journal com criação confirmada retoma o bind de A preservando a configuração de B", async () => {
    const h = harness();
    Object.assign(h.journal[0]!.metadata, {
      createdContext: { condominiumId: "fictitious-existing-A" }
    });
    await h.run(
      "resumeSetup",
      { userId: "fictitious-user" },
      { condominiumId: "fictitious-existing-A" }
    );
    expect(h.state.stage).toBe("condominium_name");
    expect(h.bind).toHaveBeenCalledOnce();
    expect(h.requests.map((request) => request.url)).toEqual([
      "/v1/condominiums/fictitious-existing-A/context",
      "/v1/condominiums/fictitious-existing-A/chats"
    ]);
    expect(h.state.stage).toBe("condominium_name");
    expect(h.state.index).toBe(2);
  });
  it("AC-2709: nova conversa não substitui as falas do cadastro pendente por sua saudação", async () => {
    const h = harness();
    await h.run("switchCondominium", { condominiumId: "fictitious-existing-A" });
    await h.run("createChat");
    expect(h.state.error).toBe("");
    expect(h.state.activeChatId).toBe("fictitious-new-chat");
    expect(h.state.messages).toEqual(h.originalJournal[0]!.messages);
    expect(h.state.setupChatId).toBeUndefined();
    expect(h.state.stage).toBe("condominium_count");
    expect(h.message).toHaveBeenCalledWith(
      { stage: "new_conversation", managerName: "Pessoa fictícia" },
      { userId: "fictitious-user" },
      { condominiumId: "fictitious-existing-A", chatId: "fictitious-new-chat" }
    );
    expect(h.bind).not.toHaveBeenCalled();
    await h.run("startCondominiumConversation");
    expect(h.state.messages).toEqual(h.originalJournal[0]!.messages);
    expect(h.journal).toEqual(h.originalJournal);
  });
  it("AC-4410: volta ao mesmo existente depois de continuar setup exige revalidação", async () => {
    const h = harness();
    await h.run("switchCondominium", { condominiumId: "fictitious-existing-A" });
    await h.run("startCondominiumConversation");
    await h.run("switchCondominium", { condominiumId: "fictitious-existing-A" });
    expect(h.requests).toHaveLength(4);
    expect(h.state.mode).toBe("existing-conversation");
    expect(h.state.stage).toBe("condominium_count");
    expect(h.bind).not.toHaveBeenCalled();
  });
  it("AC-2709: recuperação realmente concluída mantém o vínculo canônico existente", async () => {
    const h = harness();
    h.journal[0]!.metadata.setup.condominiumCount = 1;
    Object.assign(h.journal[0]!.metadata, {
      createdContext: { condominiumId: "fictitious-existing-A" }
    });
    await h.run(
      "resumeSetup",
      { userId: "fictitious-user" },
      { condominiumId: "fictitious-existing-A" }
    );
    expect(h.state.stage).toBe("complete");
    expect(h.bind).toHaveBeenCalledOnce();
    expect(h.state.context?.condominiumId).toBe("fictitious-existing-A");
  });
  it("AC-2708: timeline local distingue journal pendente de chat escolhido", () => {
    const expression = source.match(/const timelineScope = ([^;]+);/u)![1]!;
    const scope = new Function(
      "identityHeadersKey",
      "context",
      "activeChatId",
      "setupInProgress",
      "setupSession",
      `return (${expression});`
    );
    const context = { condominiumId: "fictitious-existing-A" };
    expect(scope("user", context, "chat", true, { current: "setup" })).not.toBe(
      scope("user", context, "chat", false, { current: "setup" })
    );
  });
  it("AC-4410: novo pedido de adicionar outro bloqueia troca enquanto a fala está pendente", async () => {
    const h = harness("complete");
    let finish!: (value: string) => void;
    h.message.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        })
    );
    const starting = h.run("startCondominiumConversation") as Promise<void>;
    expect(h.state.busy).toBe(true);
    await h.run("switchCondominium", { condominiumId: "fictitious-existing-A" });
    expect(h.transport).not.toHaveBeenCalled();
    finish("Fala fictícia da solicitação explícita.");
    await starting;
    expect(h.state.busy).toBe(false);
    expect(h.state.stage).toBe("condominium_name");
    expect(h.state.mode).toBe("setup");
  });
  it("AC-4410: botão da carteira permite escolha com setup pendente e bloqueia trabalho ativo", () => {
    const file = ts.createSourceFile(
      "App.tsx",
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    );
    let predicate: string | undefined;
    const visit = (node: ts.Node): void => {
      if (ts.isJsxOpeningElement(node) && node.tagName.getText(file) === "button") {
        const attributes = node.attributes.properties.filter(ts.isJsxAttribute);
        const className = attributes.find(
          (attribute) => attribute.name.getText(file) === "className"
        );
        if (className?.initializer?.getText(file).includes("condominium-directory-item")) {
          const disabled = attributes.find(
            (attribute) => attribute.name.getText(file) === "disabled"
          );
          if (disabled?.initializer && ts.isJsxExpression(disabled.initializer)) {
            predicate = disabled.initializer.expression?.getText(file);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
    expect(predicate).toBeDefined();
    const disabled = new Function(
      "setupStage",
      "setupInProgress",
      "condominiumsPending",
      "busy",
      "chatDocumentUploading",
      "entryPending",
      `return (${predicate});`
    );
    expect(disabled("condominium_count", true, false, false, false, false)).toBe(false);
    for (let index = 0; index < 4; index++) {
      const guards = [false, false, false, false];
      guards[index] = true;
      expect(disabled("condominium_count", true, ...guards)).toBe(true);
    }
  });
});
