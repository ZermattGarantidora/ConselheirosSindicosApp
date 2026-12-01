import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  AccessDeniedError,
  createUserId,
  type AuthorizedCondominiumContext
} from "../../apps/api/identity/authorized-condominium-context.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import {
  createInMemorySupportChatStore,
  createSupportChatService,
  validateSupportCursor
} from "../../apps/api/support/support-chat.js";

const reviewer = "99999999-9999-4999-8999-999999999999";
const context: AuthorizedCondominiumContext = {
  userId: createUserId("11111111-1111-4111-8111-111111111111"),
  condominiumId: createCondominiumId("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"),
  roleKey: "manager",
  membershipRevision: "FICTICIO",
  permissions: ["document:read", "document:upload"]
};
function harness() {
  const store = createInMemorySupportChatStore();
  let revoked = false,
    time = Date.parse("2026-12-01T12:00:00Z");
  const options = {
    store,
    recipientId: reviewer,
    policy: {
      dataPolicyRevision: "synthetic-only" as const,
      allowedUserIds: [context.userId, reviewer],
      expiresAt: "2026-12-02T23:59:59.000Z"
    },
    now: () => new Date(time++),
    authorize: async () => {
      if (revoked) throw new AccessDeniedError();
    }
  };
  return {
    store,
    options,
    service: createSupportChatService(options),
    revoke: () => {
      revoked = true;
    }
  };
}
const input = () => ({
  requestId: randomUUID(),
  text: "FICTÍCIO. Preciso de ajuda com a leitura."
});
describe("Spec 083 — suporte humano", () => {
  it("AC-8301/03: envia somente texto explícito, responde e recupera numa instância nova", async () => {
    const h = harness();
    expect((await h.service.history(context)).items).toEqual([]);
    expect(h.service.capability(reviewer)).toEqual({
      enabled: true,
      canReview: true,
      durable: false
    });
    const body = input(),
      first = await h.service.send(context, body);
    expect(await h.service.send(context, body)).toEqual(first);
    expect(first).not.toHaveProperty("requestId");
    expect(first).not.toHaveProperty("senderId");
    const inbox = await h.service.inbox(reviewer);
    expect(inbox.items).toHaveLength(1);
    expect((await h.service.review(reviewer, first.threadId)).items).toEqual([first]);
    const reply = await h.service.reply(reviewer, first.threadId, {
      ...input(),
      text: "FICTÍCIO. Confira o formato do arquivo."
    });
    expect(reply.sender).toBe("support");
    expect((await createSupportChatService(h.options).history(context)).items).toEqual([
      first,
      reply
    ]);
    await expect(
      h.service.send(context, { ...body, text: "FICTÍCIO. Conteúdo diferente." })
    ).rejects.toMatchObject({ statusCode: 409 });
    const otherContext = {
      ...context,
      condominiumId: createCondominiumId("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
    };
    await expect(h.service.send(otherContext, body)).rejects.toMatchObject({ statusCode: 409 });
  });
  it("AC-8302: não autoriza outra conta, condomínio, operador ou associação revogada", async () => {
    const h = harness(),
      first = await h.service.send(context, input());
    expect((await h.service.history({ ...context, userId: createUserId(reviewer) })).items).toEqual(
      []
    );
    expect(
      (
        await h.service.history({
          ...context,
          condominiumId: createCondominiumId("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
        })
      ).items
    ).toEqual([]);
    await expect(h.service.inbox(context.userId)).rejects.toMatchObject({ statusCode: 403 });
    await expect(h.service.review(context.userId, first.threadId)).rejects.toMatchObject({
      statusCode: 403
    });
    await expect(h.service.reply(context.userId, first.threadId, input())).rejects.toMatchObject({
      statusCode: 403
    });
    await expect(h.service.reply(reviewer, randomUUID(), input())).rejects.toMatchObject({
      statusCode: 404
    });
    await expect(h.service.review(reviewer, "invalid")).rejects.toMatchObject({ statusCode: 400 });
    await expect(h.store.messages(reviewer, randomUUID())).rejects.toMatchObject({
      statusCode: 404
    });
    const changed = createSupportChatService({
      ...h.options,
      recipientId: "88888888-8888-4888-8888-888888888888"
    });
    await expect(
      changed.review("88888888-8888-4888-8888-888888888888", first.threadId)
    ).rejects.toMatchObject({ statusCode: 404 });
    h.revoke();
    await expect(h.service.history(context)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(h.service.send(context, input())).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(h.service.reply(reviewer, first.threadId, input())).rejects.toBeInstanceOf(
      AccessDeniedError
    );
    await expect(h.service.inbox(reviewer)).rejects.toMatchObject({ statusCode: 503 });
  });
  it.each([
    null,
    {},
    { requestId: "invalid", text: "x" },
    { requestId: randomUUID(), text: " " },
    { requestId: randomUUID(), text: "x".repeat(2001) },
    { requestId: randomUUID(), text: "\u0000" }
  ])("AC-8303: rejeita entrada inválida %j", async (value) => {
    const h = harness();
    await expect(h.service.send(context, value)).rejects.toMatchObject({ statusCode: 400 });
    expect((await h.service.inbox(reviewer)).items).toHaveLength(0);
  });
  it("AC-8303: remove espaços periféricos e aceita o limite exato", async () => {
    const h = harness();
    expect((await h.service.send(context, { ...input(), text: "  FICTÍCIO  " })).text).toBe(
      "FICTÍCIO"
    );
    expect(
      (await h.service.send(context, { ...input(), text: "x".repeat(2000) })).text
    ).toHaveLength(2000);
  });
  it("AC-8304: pagina 51 mensagens sem repetir nem omitir a fronteira", async () => {
    const h = harness();
    for (let i = 0; i < 51; i++)
      await h.service.send(context, { ...input(), text: `FICTÍCIO ${i}` });
    const first = await h.service.history(context);
    expect(first.items).toHaveLength(50);
    expect(first.nextCursor).not.toBeNull();
    const last = await h.service.history(context, first.nextCursor);
    expect(last.items.map((m) => m.text)).toEqual(["FICTÍCIO 50"]);
    expect(last.nextCursor).toBeNull();
    const thread = (await h.service.inbox(reviewer)).items[0]!;
    expect(
      (await h.service.inbox(reviewer, `${thread.createdAt}|${thread.id}`)).items
    ).toHaveLength(0);
    expect((await h.service.review(reviewer, thread.id, first.nextCursor)).items).toEqual(
      last.items
    );
  });
  it.each([
    null,
    1,
    "",
    "bad|id",
    "2026-12-01|11111111-1111-4111-8111-111111111111",
    "2026-12-01T00:00:00.000Z|bad",
    "2026-12-01T00:00:00.000Z|11111111-1111-4111-8111-111111111111|extra"
  ])("AC-8304: rejeita cursor inválido %j", (value) => {
    expect(() => validateSupportCursor(value)).toThrow();
  });
  it("AC-8305: configuração ausente não promete entrega e configuração inválida falha", async () => {
    const h = harness(),
      disabled = createSupportChatService({
        store: h.store,
        now: h.options.now,
        authorize: h.options.authorize
      });
    expect(disabled.capability(reviewer).enabled).toBe(false);
    await expect(disabled.history(context)).rejects.toMatchObject({ statusCode: 503 });
    await expect(disabled.inbox(reviewer)).rejects.toMatchObject({ statusCode: 503 });
    expect(() => createSupportChatService({ ...h.options, recipientId: "invalid" })).toThrow();
  });
  it("AC-8302/05: escopo sintético é obrigatório, imutável e expiração impede novas operações", async () => {
    const h = harness();
    const { policy: _policy, ...withoutPolicy } = h.options;
    expect(_policy).toBeDefined();
    expect(() => createSupportChatService(withoutPolicy)).toThrow("autorização sintética");
    const restricted = createSupportChatService({
      ...h.options,
      policy: { ...h.options.policy, allowedUserIds: [reviewer] }
    });
    await expect(restricted.send(context, input())).rejects.toMatchObject({ statusCode: 403 });
    const first = await h.service.send(context, input());
    await expect(restricted.review(reviewer, first.threadId)).rejects.toMatchObject({
      statusCode: 404
    });
    await expect(restricted.inbox(reviewer)).rejects.toMatchObject({ statusCode: 503 });
    const expired = createSupportChatService({
      ...h.options,
      now: () => new Date(h.options.policy.expiresAt)
    });
    await expect(expired.history(context)).rejects.toMatchObject({ statusCode: 503 });
    await expect(expired.reply(reviewer, first.threadId, input())).rejects.toMatchObject({
      statusCode: 503
    });
    h.options.policy.allowedUserIds.length = 0;
    expect((await h.service.history(context)).items).toHaveLength(1);
    for (const policy of [
      { ...h.options.policy, expiresAt: "invalid" },
      { ...h.options.policy, allowedUserIds: [""] },
      { ...h.options.policy, allowedUserIds: [] }
    ])
      expect(() => createSupportChatService({ ...h.options, policy })).toThrow();
  });
});
