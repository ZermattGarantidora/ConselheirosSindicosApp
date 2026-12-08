import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { it, expect, vi } from "vitest";
import { createApi } from "../../apps/api/app/create-api.js";
import { createLocalAccessCodeService } from "../../apps/api/identity/local-access-code-store.js";
import { createInMemoryConversationStore } from "../../apps/api/answers/conversation-store.js";
import { createInMemoryChatRepository } from "../../apps/api/chats/chat-repository.js";
import { createUserId } from "../../apps/api/identity/authorized-condominium-context.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import { createRealPilotAuthoringModel } from "../../apps/api/authoring/real-pilot-authoring-model.js";
import { createSyntheticObservedConsumption } from "../../apps/api/security/observed-consumption.js";
import { extractPdfTextByPage } from "../../apps/api/documents/extract-pdf-text.js";
import { syntheticDocumentPlan, approvedDocumentReview } from "../fixtures/document-authoring.js";
import { realPilotFixture, realFixtureB } from "../fixtures/real-pilot.js";
import {
  observedFixtureNow,
  observedFixtureUser,
  observedFixtureCondominium
} from "../fixtures/observed-execution.js";
it("AC-8805/08: autoria observada integrada exige aceite e hash exatos, PDF confirmado e conta B negada", async () => {
  const f = realPilotFixture(),
    directory = await mkdtemp(join(tmpdir(), "alvitra-real-authoring-"));
  const access = await createLocalAccessCodeService(directory),
    store = createInMemoryConversationStore(),
    chats = createInMemoryChatRepository();
  const consumption = createSyntheticObservedConsumption({
    confirmation: "synthetic-only",
    policy: f.input.consumptionPolicy,
    authorizeOperation: async () => true,
    now: () => new Date(observedFixtureNow)
  });
  const context = {
    userId: createUserId(observedFixtureUser),
    condominiumId: createCondominiumId(observedFixtureCondominium),
    roleKey: "manager" as const,
    membershipRevision: "synthetic",
    permissions: ["document:read", "document:upload"] as const
  };
  const transport = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
    const body = JSON.parse(String(init!.body)),
      data = JSON.parse(body.input[1].content);
    const value = body.text.format.name.endsWith("write")
      ? syntheticDocumentPlan(data.request, data.sources)
      : approvedDocumentReview(data.plan, data.sources, data.sourceHash);
    return new Response(
      JSON.stringify({
        status: "completed",
        output: [
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: JSON.stringify(value) }]
          }
        ]
      })
    );
  });
  const model = createRealPilotAuthoringModel({
    configuration: f.configuration,
    apiKey: "synthetic-not-a-key",
    store: consumption.ports.operationStore,
    resolveScope: async (scope) => {
      if (
        scope.userId !== context.userId ||
        scope.condominiumId !== context.condominiumId ||
        !(await chats.find(context, scope.chatId))
      )
        throw Error("Denied");
      return context;
    },
    sourcesAreCurrent: async (input) =>
      Array.isArray(input.data.sources) &&
      input.data.sources.every((s) => s.kind === "user_report"),
    authorize: async () => true,
    now: () => observedFixtureNow,
    fetch: transport
  });
  const options = {
    accessCodeAuth: access,
    conversationStore: store,
    chatRepository: chats,
    documentAuthoringModel: model,
    membershipRepository: {
      findMembership: async (input: { userId: string; condominiumId: string }) =>
        input.userId === context.userId && input.condominiumId === context.condominiumId
          ? {
              userId: context.userId,
              condominiumId: context.condominiumId,
              roleKey: "manager" as const,
              status: "active" as const,
              validFrom: new Date(observedFixtureNow - 1000),
              revision: context.membershipRevision
            }
          : undefined
    }
  };
  let app = createApi(options);
  try {
    const login = async (user: string) => {
      const code = await access.provision(user);
      const response = await app.inject({
        method: "POST",
        url: "/v1/access/login",
        payload: { code }
      });
      expect(response.statusCode).toBe(200);
      return String(response.headers["set-cookie"]).split(";")[0]!;
    };
    const a = { cookie: await login(observedFixtureUser) },
      b = { cookie: await login(realFixtureB) };
    const chat = randomUUID(),
      id = randomUUID();
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/v1/condominiums/${context.condominiumId}/chats`,
          headers: a,
          payload: { id: chat, title: "FICTÍCIO" }
        })
      ).statusCode
    ).toBe(201);
    const base = `/v1/condominiums/${context.condominiumId}/chats/${chat}`,
      proposalUrl = `${base}/document-proposals/${id}`,
      draftUrl = `${base}/document-drafts/${id}`;
    const request = {
      title: "FICTÍCIO. Comunicado",
      documentKind: "Comunicado",
      operation: "create",
      request: "Organize o relato sem inventar fatos.",
      report: "FICTÍCIO. O salão ficará fechado para limpeza. A reabertura não foi definida.",
      documentVersionIds: []
    };
    const proposed = await app.inject({
      method: "POST",
      url: proposalUrl,
      headers: a,
      payload: request
    });
    expect(proposed.statusCode, proposed.body).toBe(200);
    const proposal = proposed.json().proposal;
    expect(transport).toHaveBeenCalledTimes(2);
    const accepted = await app.inject({
      method: "POST",
      url: `${proposalUrl}/decide`,
      headers: a,
      payload: { hash: proposal.hash, accept: true }
    });
    expect(accepted.statusCode, accepted.body).toBe(200);
    const draft = accepted.json().draft;
    expect(
      (await app.inject({ url: `${draftUrl}/pdf?hash=${draft.hash}`, headers: a })).statusCode
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: "POST",
          url: `${draftUrl}/decide`,
          headers: a,
          payload: { expectedEvent: draft.event, hash: draft.hash, confirm: true, reviewed: true }
        })
      ).statusCode
    ).toBe(200);
    await app.close();
    app = createApi(options);
    const pdf = await app.inject({ url: `${draftUrl}/pdf?hash=${draft.hash}`, headers: a });
    expect(pdf.statusCode, pdf.body).toBe(200);
    expect(
      (await extractPdfTextByPage(pdf.rawPayload)).map((p) => p.extractedText).join(" ")
    ).toContain("reabertura não foi definida");
    expect(
      (await app.inject({ url: `${draftUrl}/pdf?hash=${draft.hash}`, headers: b })).statusCode
    ).toBe(403);
    expect(
      (await app.inject({ method: "POST", url: proposalUrl, headers: a, payload: request }))
        .statusCode
    ).toBe(200);
    expect(transport).toHaveBeenCalledTimes(2);
    expect((await consumption.snapshot()).operations.map((r) => [r.currency, r.state])).toEqual([
      ["USD", "completed"],
      ["USD", "completed"]
    ]);
  } finally {
    await app.close();
    expect(resolve(dirname(directory))).toBe(resolve(tmpdir()));
    expect(basename(directory)).toMatch(/^alvitra-real-authoring-/u);
    await rm(directory, { recursive: true, force: true });
  }
});
