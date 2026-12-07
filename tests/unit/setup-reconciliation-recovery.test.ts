import { readFileSync } from "node:fs";
import Fastify from "fastify";
import ts from "typescript";
import { expect, it, onTestFinished } from "vitest";
import { createInMemoryConversationStore } from "../../apps/api/answers/conversation-store.js";
import { registerConversationJournal } from "../../apps/api/app/conversation-journal.js";
import { createInMemoryChatRepository } from "../../apps/api/chats/chat-repository.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import {
  createUserId,
  type AuthorizedCondominiumContext
} from "../../apps/api/identity/authorized-condominium-context.js";
import { createEmptyChat, openChatSession } from "../../apps/web/chat-session.js";
import { loadTimeline, mergeTimeline, recoverSetup } from "../../apps/web/conversation-timeline.js";

const source = readFileSync("apps/web/App.tsx", "utf8");
function extracted(name: string, bindings: Record<string, unknown>) {
  const file = ts.createSourceFile(
    "App.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  let found: ts.FunctionDeclaration | undefined;
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node;
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (!found) throw Error(`Missing App handler ${name}`);
  const code = ts.transpileModule(`export ${found.getText(file)}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
  }).outputText;
  const result: Record<string, (...args: unknown[]) => unknown> = {};
  new Function("exports", ...Object.keys(bindings), code)(result, ...Object.values(bindings));
  return result[name]!;
}

async function fixture() {
  const user = createUserId("fictitious-recovery-user");
  const store = createInMemoryConversationStore();
  const chats = createInMemoryChatRepository(() => new Date("2026-12-03T18:00:00.000Z"));
  const app = Fastify({ logger: false });
  onTestFinished(() => app.close());
  const contexts = new Map<string, AuthorizedCondominiumContext>();
  const creations: string[] = [];
  const controls = { authorized: true, failBind: false, dropSetupAck: false, setupCalls: 0 };
  const statuses: { path: string; status: number }[] = [];
  registerConversationJournal(app, {
    store,
    chats,
    user: () => user,
    resolve: async (_request, id) => {
      const context = contexts.get(id);
      if (!context || !controls.authorized) throw Error("Fictitious access denied");
      return context;
    },
    now: () => new Date("2026-12-03T18:00:00.000Z")
  });
  app.post<{ Body: { stage: string; message: string } }>("/v1/chat/setup-turn", async (request) => {
    controls.setupCalls++;
    return {
      message: "Resposta sintética confirmada.",
      intent: "answer",
      update:
        request.body.stage === "condominium_name"
          ? { field: "condominium_name", value: request.body.message }
          : { field: "unit_count", value: Number(request.body.message) }
    };
  });
  app.post<{ Body: { name: string; unitCount: number } }>("/v1/condominiums", async (request) => {
    const id = `fictitious-created-${creations.length + 1}`;
    const context: AuthorizedCondominiumContext = {
      condominiumId: createCondominiumId(id),
      userId: user,
      roleKey: "manager",
      membershipRevision: "fictitious-membership",
      permissions: ["document:read", "document:upload"]
    };
    contexts.set(id, context);
    creations.push(request.body.name);
    return context;
  });
  app.get<{ Params: { condominiumId: string } }>(
    "/v1/condominiums/:condominiumId/context",
    async (request, reply) =>
      controls.authorized
        ? contexts.get(request.params.condominiumId)
        : reply.code(403).send({ message: "Acesso fictício revogado." })
  );
  app.get<{ Params: { condominiumId: string } }>(
    "/v1/condominiums/:condominiumId/chats",
    async (request) => ({
      chats: await chats.list(contexts.get(request.params.condominiumId)!),
      nextCursor: null
    })
  );
  const localFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (controls.failBind && init?.method === "POST" && url.endsWith("/setup-history")) {
      statuses.push({ path: url, status: 503 });
      return Response.json({ message: "Associação fictícia interrompida." }, { status: 503 });
    }
    const response = await app.inject({
      method: (init?.method ?? "GET") as "GET" | "POST",
      url,
      headers: Object.fromEntries(new Headers(init?.headers)),
      ...(init?.body === undefined ? {} : { payload: String(init.body) })
    });
    statuses.push({ path: url.split("?")[0]!, status: response.statusCode });
    const headers = new Headers();
    for (const [key, value] of Object.entries(response.headers))
      if (typeof value === "string") headers.set(key, value);
    const dropAck = controls.dropSetupAck && url.endsWith("/setup-turn");
    if (dropAck) controls.dropSetupAck = false;
    return new Response(
      response.statusCode === 204 ? null : dropAck ? '{"message":' : response.body,
      {
        status: response.statusCode,
        headers
      }
    );
  };
  const state: Record<string, unknown> = {
    setupStage: "manager_name",
    setupNavigationMode: "setup",
    context: undefined,
    setupMessages: [],
    setupCondominiumTotal: 0,
    setupCondominiumIndex: 1,
    setupCondominiumName: "",
    setupManagerName: "",
    activeChatId: undefined,
    busy: false,
    question: "",
    conversationError: "",
    chats: []
  };
  const setupSession = { current: undefined as string | undefined };
  const pendingReceipts = { current: new Map() };
  const pendingSetupTurn = { current: undefined };
  const setters = Object.fromEntries(
    [
      "setupManagerName",
      "setupCondominiumName",
      "setupCondominiumTotal",
      "setupCondominiumIndex",
      "setupStage",
      "setupMessages",
      "setupNavigationMode",
      "context",
      "chats",
      "activeChatId",
      "setupChatId",
      "entered",
      "busy",
      "question",
      "conversationError",
      "answer",
      "submittedQuestion",
      "selectedCitation",
      "timelineRevision"
    ].map((field) => [
      "set" + field[0]!.toUpperCase() + field.slice(1),
      (value: unknown) => {
        state[field] =
          typeof value === "function"
            ? (value as (previous: unknown) => unknown)(state[field])
            : value;
      }
    ])
  );
  const call = (name: string, ...args: unknown[]): unknown =>
    extracted(name, {
      ...state,
      ...setters,
      authMode: "real",
      developmentIdentity: undefined,
      setupInProgress: state.setupStage !== "complete" && state.setupNavigationMode === "setup",
      timelineScope: `fictitious:${String(state.setupStage)}:${setupSession.current ?? ""}`,
      setupSession,
      pendingReceipts,
      pendingSetupTurn,
      requestHeaders: () => ({}),
      fetch: localFetch,
      conversationFetch: (...args: unknown[]) => call("conversationFetch", ...args),
      bindSetupHistory: (...args: unknown[]) => call("bindSetupHistory", ...args),
      requestSetupTurn: (...args: unknown[]) => call("requestSetupTurn", ...args),
      createCondominiumFromSetup: (...args: unknown[]) =>
        call("createCondominiumFromSetup", ...args),
      loadTimeline,
      mergeTimeline,
      recoverSetup,
      openChatSession,
      createEmptyChat,
      appendSetupMessage: (role: string, text: string) =>
        (state.setupMessages as unknown[]).push({ id: crypto.randomUUID(), role, text }),
      readMessage: async (response: Response, fallback: string) =>
        ((await response.json()) as { message?: string }).message ?? fallback
    })(...args);
  const firstTurn = await localFetch("/v1/chat/setup-turn", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      stage: "unit_count",
      message: "10",
      condominiumName: "Fictício A",
      managerName: "Pessoa fictícia",
      condominiumCount: 2,
      condominiumIndex: 1
    })
  });
  const originalSession = firstTurn.headers.get("x-setup-session-id");
  expect(originalSession).toBeTruthy();
  const firstCreation = await localFetch("/v1/condominiums", {
    method: "POST",
    headers: { "content-type": "application/json", "x-setup-session-id": originalSession! },
    body: JSON.stringify({ name: "Fictício A", unitCount: 10 })
  });
  expect(firstCreation.status).toBe(200);
  return { call, state, setupSession, store, chats, contexts, creations, controls, statuses, user };
}

it("AC-2710: criação A confirmada sem bind retoma A e permite B sem409 nem reassociar A", async () => {
  const h = await fixture();
  await h.call("resumeSetup", undefined, h.contexts.get("fictitious-created-1"));
  expect(h.state.setupStage).toBe("condominium_name");
  expect(h.state.setupCondominiumIndex).toBe(2);
  expect(await h.store.pendingSetup(h.user)).toBeUndefined();
  expect(h.setupSession.current).toBeUndefined();
  await h.call("advanceSetup", "Fictício B");
  await h.call("advanceSetup", "20");
  expect(h.creations).toEqual(["Fictício A", "Fictício B"]);
  expect(h.state.setupStage).toBe("complete");
  expect(h.state.conversationError).toBe("");
  expect(h.statuses.some((item) => item.status === 409)).toBe(false);
  for (const [id, expected] of [
    ["fictitious-created-1", "fictitious-created-1"],
    ["fictitious-created-2", "fictitious-created-2"]
  ]) {
    const context = h.contexts.get(id!)!;
    const saved = await h.chats.list(context);
    expect(saved).toHaveLength(1);
    const history = await h.store.list({
      kind: "chat",
      userId: h.user,
      condominiumId: context.condominiumId,
      chatId: saved[0]!.id
    });
    const created = history.entries.filter((entry) => entry.metadata.createdContext !== undefined);
    expect(created).toHaveLength(1);
    expect(created[0]!.metadata.createdContext).toMatchObject({ condominiumId: expected });
  }
});

it.each(["authorization", "bind"] as const)(
  "AC-2710: falha %s preserva a criação confirmada e não libera próxima criação",
  async (failure) => {
    const h = await fixture();
    if (failure === "authorization") h.controls.authorized = false;
    else h.controls.failBind = true;
    await expect(
      h.call("resumeSetup", undefined, h.contexts.get("fictitious-created-1"))
    ).rejects.toThrow();
    expect(h.creations).toEqual(["Fictício A"]);
    expect(h.state.setupStage).toBe("condominium_name");
    expect(h.state.entered).not.toBe(true);
    expect(await h.store.pendingSetup(h.user)).toBeTruthy();
    expect(h.setupSession.current).toBeTruthy();
  }
);

it("AC-5820: ACK perdido depois do journal repete a intenção sem gerar ou gravar outra fala", async () => {
  const h = await fixture();
  await h.call("resumeSetup", undefined, h.contexts.get("fictitious-created-1"));
  const callsBefore = h.controls.setupCalls;
  h.controls.dropSetupAck = true;
  await h.call("advanceSetup", "Fictício B");
  expect(h.state.question).toBe("Fictício B");
  expect(h.state.setupStage).toBe("condominium_name");
  expect(h.state.conversationError).toBe(
    "Não foi possível confirmar a resposta. Tente enviar novamente."
  );
  await h.call("advanceSetup", "Fictício B");
  expect(h.state.setupStage).toBe("unit_count");
  expect(h.state.conversationError).toBe("");
  expect(h.controls.setupCalls - callsBefore).toBe(1);
  const sessionId = await h.store.pendingSetup(h.user);
  expect(sessionId).toBeTruthy();
  const journal = await h.store.list({ kind: "setup", userId: h.user, setupSessionId: sessionId! });
  expect(journal.entries).toHaveLength(1);
  expect(journal.entries[0]?.messages.filter((message) => message.role === "user")).toHaveLength(1);
  expect(
    (h.state.setupMessages as { role: string; text: string }[]).filter(
      (message) => message.role === "user" && message.text === "Fictício B"
    )
  ).toHaveLength(1);
  expect(h.creations).toEqual(["Fictício A"]);
});
