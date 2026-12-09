import { describe, it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { realPilotFixture, realFixtureB, realFixtureAdmin } from "../fixtures/real-pilot.js";
import {
  observedFixtureNow,
  observedFixtureCondominium,
  observedFixtureUser
} from "../fixtures/observed-execution.js";
import {
  createSupportChatService,
  createInMemorySupportChatStore
} from "../../apps/api/support/support-chat.js";
import {
  createUserId,
  type AuthorizedCondominiumContext
} from "../../apps/api/identity/authorized-condominium-context.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
describe("Spec 088 — suporte real com autorização privada", () => {
  it("AC-8806: contas comuns isoladas e destinatários explícitos veem somente suporte", async () => {
    const f = realPilotFixture(),
      store = createInMemorySupportChatStore();
    let allowed = true;
    const options = {
      store,
      recipientIds: [realFixtureAdmin],
      policy: {
        dataPolicyRevision: f.capabilities.dataPolicyRevision,
        allowedUserIds: f.capabilities.allowedUserIds,
        expiresAt: f.capabilities.expiresAt
      },
      now: () => new Date(observedFixtureNow),
      authorize: async () => {},
      authorizePolicy: async () => allowed
    };
    const a: AuthorizedCondominiumContext = {
      userId: createUserId(observedFixtureUser),
      condominiumId: createCondominiumId(observedFixtureCondominium),
      roleKey: "manager",
      membershipRevision: "synthetic",
      permissions: ["document:read", "document:upload"]
    };
    const b = { ...a, userId: createUserId(realFixtureB) };
    const excludedId = "88888888-8888-4888-8888-888888888888",
      excludedThread = randomUUID();
    await store.append(
      excludedId,
      {
        id: excludedThread,
        participantId: excludedId,
        condominiumId: a.condominiumId,
        recipientId: realFixtureAdmin,
        recipientIds: [realFixtureAdmin],
        createdAt: new Date(observedFixtureNow).toISOString()
      },
      {
        id: randomUUID(),
        threadId: excludedThread,
        senderId: excludedId,
        sender: "participant",
        requestId: randomUUID(),
        inputHash: "a".repeat(64),
        text: "FICTÍCIO. Histórico técnico preservado fora da coorte.",
        createdAt: new Date(observedFixtureNow).toISOString()
      }
    );
    const service = createSupportChatService(options);
    expect((await service.history(a)).items).toEqual([]);
    const body = { requestId: randomUUID(), text: "FICTÍCIO. Relato explícito de A." };
    const first = await service.send(a, body);
    expect(await service.send(a, body)).toEqual(first);
    expect((await service.history(b)).items).toEqual([]);
    await expect(service.review(b.userId, first.threadId)).rejects.toMatchObject({
      statusCode: 403
    });
    await expect(service.inbox(a.userId)).rejects.toMatchObject({ statusCode: 403 });
    expect((await service.inbox(realFixtureAdmin)).items).toHaveLength(1);
    expect(await store.find(excludedId, excludedThread)).toBeDefined();
    expect(await store.inbox(realFixtureAdmin)).toHaveLength(2);
    await service.reply(realFixtureAdmin, first.threadId, {
      requestId: randomUUID(),
      text: "FICTÍCIO. Resposta humana."
    });
    expect((await createSupportChatService(options).history(a)).items).toHaveLength(2);
    expect(service.capability(a.userId).canReview).toBe(false);
    allowed = false;
    await expect(service.history(a)).rejects.toMatchObject({ statusCode: 503 });
    await expect(
      service.send(a, { requestId: randomUUID(), text: "FICTÍCIO" })
    ).rejects.toMatchObject({ statusCode: 503 });
    const { authorizePolicy: _authorization, ...unbound } = options;
    void _authorization;
    expect(() => createSupportChatService(unbound)).toThrow();
  });
  it("AC-8803/06: revogação durante leitura nega entrega sem remover histórico", async () => {
    const f = realPilotFixture(),
      store = createInMemorySupportChatStore();
    let allowed = true;
    const service = createSupportChatService({
      store,
      recipientIds: [realFixtureAdmin],
      policy: {
        dataPolicyRevision: f.capabilities.dataPolicyRevision,
        allowedUserIds: f.capabilities.allowedUserIds,
        expiresAt: f.capabilities.expiresAt
      },
      authorizePolicy: async () => allowed,
      now: () => new Date(observedFixtureNow),
      authorize: async () => {}
    });
    const a: AuthorizedCondominiumContext = {
      userId: createUserId(observedFixtureUser),
      condominiumId: createCondominiumId(observedFixtureCondominium),
      roleKey: "manager",
      membershipRevision: "synthetic",
      permissions: ["document:read", "document:upload"]
    };
    await service.send(a, { requestId: randomUUID(), text: "FICTÍCIO. Mensagem preservada." });
    const messages = store.messages;
    vi.spyOn(store, "messages").mockImplementation(async (...args) => {
      const result = await messages(...args);
      allowed = false;
      return result;
    });
    await expect(service.history(a)).rejects.toMatchObject({ statusCode: 503 });
  });
});
