import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { afterEach, expect, it, vi } from "vitest";
import { registerConversationJournal } from "../../apps/api/app/conversation-journal.js";
import { createInMemoryConversationStore } from "../../apps/api/answers/conversation-store.js";
import { createInMemoryChatRepository } from "../../apps/api/chats/chat-repository.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import {
  createUserId,
  type AuthorizedCondominiumContext
} from "../../apps/api/identity/authorized-condominium-context.js";
const context: AuthorizedCondominiumContext = {
  condominiumId: createCondominiumId("22222222-2222-4222-8222-222222222222"),
  userId: createUserId("11111111-1111-4111-8111-111111111111"),
  roleKey: "manager",
  permissions: ["document:read", "document:upload"],
  membershipRevision: "1"
};
const chatId = "33333333-3333-4333-8333-333333333333";
const apps: ReturnType<typeof Fastify>[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});
async function fixture(removeDuringReplay = false) {
  const app = Fastify();
  apps.push(app);
  const store = createInMemoryConversationStore(),
    chats = createInMemoryChatRepository();
  await chats.create(context, { id: chatId, title: "Conversa fictícia" });
  const requestId = randomUUID(),
    scope = {
      kind: "chat" as const,
      userId: context.userId,
      condominiumId: context.condominiumId,
      chatId
    };
  await store.append(scope, {
    id: randomUUID(),
    requestKey: requestId,
    inputHash: "a".repeat(64),
    createdAt: new Date().toISOString(),
    messages: [{ id: randomUUID(), role: "user", kind: "upload", text: "Original fictício" }],
    metadata: { kind: "upload" },
    response: { documentId: randomUUID(), documentVersionId: randomUUID() }
  });
  const append = vi.spyOn(store, "append"),
    validateReplay = vi.fn(async () => {
      if (removeDuringReplay) await chats.hide(context, chatId);
      return true;
    });
  registerConversationJournal(app, {
    store,
    chats,
    user: () => context.userId,
    resolve: async () => context,
    refreshReceipt: async () => context,
    now: () => new Date(),
    validateReplay
  });
  return {
    app,
    append,
    validateReplay,
    url: `/v1/condominiums/${context.condominiumId}/documents/uploads/${requestId}/receipt?chatId=${chatId}`
  };
}
it("recibo nega chat removido durante validateReplay antes de retornar confirmação", async () => {
  const f = await fixture(true);
  const response = await f.app.inject({ url: f.url });
  expect(response.statusCode).toBe(403);
  expect(response.json()).not.toHaveProperty("upload");
  expect(f.append).not.toHaveBeenCalled();
});
it("recibo confirmado exige chat atual e não cria mensagem", async () => {
  const f = await fixture();
  const response = await f.app.inject({ url: f.url });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({
    status: "confirmed",
    scope: { userId: context.userId, condominiumId: context.condominiumId, chatId }
  });
  expect(f.append).not.toHaveBeenCalled();
  expect(f.validateReplay).toHaveBeenCalledOnce();
});
it("recibo não confirmado não dispara validação de replay nem gravação", async () => {
  const f = await fixture();
  const response = await f.app.inject({
    url: f.url.replace(/uploads\/[^/]+/u, `uploads/${randomUUID()}`)
  });
  expect(response.statusCode).toBe(202);
  expect(response.json().status).toBe("unconfirmed");
  expect(f.append).not.toHaveBeenCalled();
  expect(f.validateReplay).not.toHaveBeenCalled();
});
