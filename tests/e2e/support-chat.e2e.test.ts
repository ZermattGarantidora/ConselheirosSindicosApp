import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { createApi } from "../../apps/api/app/create-api.js";
import { createDevelopmentIdentityRepository } from "../../apps/api/identity/development-identity-repository.js";
import { createInMemorySupportChatStore } from "../../apps/api/support/support-chat.js";
import { createInMemoryAccountAuth } from "../../apps/api/identity/account-auth.js";
import { createUserId } from "../../apps/api/identity/authorized-condominium-context.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
const reviewer = "99999999-9999-4999-8999-999999999999";
it("AC-8306/07: seis sessões administrativas veem e respondem o mesmo histórico; síndicos permanecem isolados", async () => {
  const auth = createInMemoryAccountAuth(),
    accounts = [];
  for (let i = 0; i < 9; i++)
    accounts.push(
      await auth.register({
        displayName: `Pessoa FICTÍCIA ${i}`,
        email: `team-${i}@example.test`,
        password: "senha sintética forte"
      })
    );
  const admins = accounts.slice(0, 6),
    participants = accounts.slice(6, 8),
    seventh = accounts[8]!;
  const ids = admins.map((a) => a.account.userId),
    condominiumId = createCondominiumId("alameda");
  const store = createInMemorySupportChatStore();
  const options = {
    accountAuth: auth,
    membershipRepository: createDevelopmentIdentityRepository(
      participants.map((a) => ({
        userId: createUserId(a.account.userId),
        condominiumId,
        roleKey: "manager",
        status: "active",
        validFrom: new Date("2026-01-01"),
        revision: "FICTÍCIO"
      }))
    ),
    now: () => new Date("2026-12-01T12:00:00.000Z"),
    supportChatStore: store,
    supportRecipientUserIds: ids,
    feedbackReviewerUserIds: ids,
    supportPolicy: {
      dataPolicyRevision: "synthetic-only" as const,
      allowedUserIds: participants.map((a) => a.account.userId),
      expiresAt: "2026-12-02T23:59:59.000Z"
    },
    syntheticSupportReview: true,
    syntheticFeedbackReview: true as const
  };
  const app = createApi(options),
    cookie = (a: typeof seventh) => ({ cookie: `conselheiro_session=${a.token}` }),
    url = "/v1/condominiums/alameda/support";
  try {
    const message = await app.inject({
      method: "POST",
      url,
      headers: cookie(participants[0]!),
      payload: {
        requestId: randomUUID(),
        text: "FICTÍCIO. Relato privado A.",
        recipientIds: [seventh.account.userId],
        sender: "support"
      }
    });
    expect(message.statusCode).toBe(201);
    const threadId = message.json().message.threadId,
      threadUrl = `/v1/support/threads/${threadId}`;
    const another = await app.inject({
      method: "POST",
      url,
      headers: cookie(participants[1]!),
      payload: { requestId: randomUUID(), text: "FICTÍCIO. Relato privado B." }
    });
    expect(another.statusCode).toBe(201);
    expect(another.json().message.threadId).not.toBe(threadId);
    for (const admin of admins) {
      const headers = cookie(admin),
        inbox = await app.inject({ url: "/v1/support/inbox", headers });
      expect(inbox.statusCode).toBe(200);
      expect(inbox.json().items.map((t: { id: string }) => t.id)).toContain(threadId);
      expect(
        (await app.inject({ url: "/v1/chat/feedback-capability", headers })).json().canReview
      ).toBe(true);
      const reply = await app.inject({
        method: "POST",
        url: threadUrl,
        headers,
        payload: { requestId: randomUUID(), text: "FICTÍCIO. Resposta da equipe." }
      });
      expect(reply.statusCode).toBe(201);
      expect(reply.json().message.sender).toBe("support");
      expect([403, 404]).toContain(
        (await app.inject({ url: "/v1/condominiums/alameda/documents", headers })).statusCode
      );
    }
    for (const admin of admins)
      expect(
        (await app.inject({ url: threadUrl, headers: cookie(admin) })).json().items
      ).toHaveLength(7);
    const own = await app.inject({ url, headers: cookie(participants[0]!) });
    expect(own.json().items).toHaveLength(7);
    expect(own.body).not.toContain("Relato privado B");
    const other = await app.inject({ url, headers: cookie(participants[1]!) });
    expect(other.json().items).toHaveLength(1);
    expect(other.body).not.toContain("Relato privado A");
    for (const a of [...participants, seventh]) {
      const headers = { ...cookie(a), "x-development-user-id": ids[0]! };
      expect((await app.inject({ url: threadUrl, headers })).statusCode).toBe(403);
      expect(
        (
          await app.inject({
            method: "POST",
            url: threadUrl,
            headers,
            payload: { requestId: randomUUID(), text: "FICTÍCIO. Forjado." }
          })
        ).statusCode
      ).toBe(403);
    }
    expect(
      (await app.inject({ url: threadUrl, headers: { "x-development-user-id": ids[0]! } }))
        .statusCode
    ).toBe(401);
    const reduced = createApi({ ...options, supportRecipientUserIds: ids.slice(1) });
    try {
      expect(
        (await reduced.inject({ url: threadUrl, headers: cookie(admins[0]!) })).statusCode
      ).toBe(403);
      expect(
        (await reduced.inject({ url: threadUrl, headers: cookie(admins[1]!) })).json().items
      ).toHaveLength(7);
      expect(
        (await reduced.inject({ url, headers: cookie(participants[0]!) })).json().threadId
      ).toBe(threadId);
    } finally {
      await reduced.close();
    }
  } finally {
    await app.close();
  }
});
it("AC-8301/02/03/05: suporte e avaliação coexistem sem copiar mensagens ou consultar IA/acervo", async () => {
  const memberships = createDevelopmentIdentityRepository(),
    store = createInMemorySupportChatStore();
  let revoked = false;
  const app = createApi({
    now: () => new Date("2026-12-01T12:00:00.000Z"),
    membershipRepository: {
      findMembership: (input) =>
        revoked ? Promise.resolve(undefined) : memberships.findMembership(input)
    },
    supportChatStore: store,
    supportRecipientUserId: reviewer,
    feedbackReviewerUserId: reviewer,
    syntheticFeedbackReview: true,
    supportPolicy: {
      dataPolicyRevision: "synthetic-only",
      allowedUserIds: ["sindico-demo", "morador-alameda-demo"],
      expiresAt: "2026-12-02T23:59:59.000Z"
    },
    syntheticSupportReview: true
  });
  const headers = { "x-development-user-id": "sindico-demo" },
    supportHeaders = { "x-development-user-id": reviewer },
    url = "/v1/condominiums/alameda/support";
  try {
    expect((await app.inject({ url: "/v1/support/capability" })).statusCode).toBe(401);
    expect((await app.inject({ url: "/v1/support/capability", headers })).json()).toEqual({
      enabled: true,
      canReview: false,
      durable: false
    });
    expect((await app.inject({ url: "/v1/chat/feedback-capability", headers })).json()).toEqual({
      canReview: false,
      reportsEnabled: true
    });
    expect(
      (await app.inject({ url: "/v1/chat/feedback-capability", headers: supportHeaders })).json()
    ).toEqual({ canReview: true, reportsEnabled: true });
    expect((await app.inject({ url, headers })).json().items).toEqual([]);
    const payload = {
      text: "FICTÍCIO. A leitura precisa de ajuda.",
      requestId: randomUUID(),
      recipientId: randomUUID(),
      sender: "support"
    };
    const sent = await app.inject({ method: "POST", url, headers, payload });
    expect(sent.statusCode).toBe(201);
    expect(sent.json().message.sender).toBe("participant");
    expect((await app.inject({ url: "/v1/chat/feedback-inbox", headers })).statusCode).toBe(403);
    const feedbackInbox = await app.inject({
      url: "/v1/chat/feedback-inbox",
      headers: supportHeaders
    });
    expect(feedbackInbox.statusCode).toBe(200);
    expect(feedbackInbox.json().reports).toEqual([]);
    expect(feedbackInbox.body).not.toContain(payload.text);
    expect((await app.inject({ method: "POST", url, headers, payload })).json()).toEqual(
      sent.json()
    );
    expect(
      (
        await app.inject({
          method: "POST",
          url,
          headers,
          payload: { ...payload, text: "Diferente" }
        })
      ).statusCode
    ).toBe(409);
    const inbox = await app.inject({ url: "/v1/support/inbox", headers: supportHeaders });
    expect(inbox.statusCode).toBe(200);
    expect(inbox.headers["cache-control"]).toBe("no-store");
    const threadId = inbox.json().items[0].id,
      threadUrl = `/v1/support/threads/${threadId}`;
    expect(
      (await app.inject({ url: threadUrl, headers: supportHeaders })).json().items
    ).toHaveLength(1);
    const response = await app.inject({
      method: "POST",
      url: threadUrl,
      headers: supportHeaders,
      payload: { requestId: randomUUID(), text: "FICTÍCIO. Confira o original." }
    });
    expect(response.statusCode).toBe(201);
    expect(response.json().message.sender).toBe("support");
    expect((await app.inject({ url, headers })).json().items).toHaveLength(2);
    for (const [path, actor] of [
      [threadUrl, headers],
      ["/v1/support/inbox", headers],
      ["/v1/condominiums/unauthorized/support", headers],
      [url, { "x-development-user-id": "morador-alameda-demo" }]
    ] as const) {
      const denied = await app.inject({ url: path, headers: actor });
      if (path === url) expect(denied.json().items).toEqual([]);
      else expect([403, 404]).toContain(denied.statusCode);
    }
    expect(
      (await app.inject({ url: "/v1/condominiums/bosque/support", headers })).json().items
    ).toEqual([]);
    expect(
      (
        await app.inject({
          method: "POST",
          url,
          headers,
          payload: { text: " ", requestId: randomUUID() }
        })
      ).statusCode
    ).toBe(400);
    expect((await app.inject({ url: `${url}?after=invalid`, headers })).statusCode).toBe(400);
    revoked = true;
    expect((await app.inject({ url, headers })).statusCode).toBe(403);
    expect((await app.inject({ url: threadUrl, headers: supportHeaders })).statusCode).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: threadUrl,
          headers: supportHeaders,
          payload: { requestId: randomUUID(), text: "FICTÍCIO" }
        })
      ).statusCode
    ).toBe(403);
  } finally {
    await app.close();
  }
});
it("AC-8305: configuração positiva sem store durável é recusada fora do harness", () => {
  expect(() =>
    createApi({
      membershipRepository: createDevelopmentIdentityRepository(),
      supportRecipientUserId: reviewer
    })
  ).toThrow("persistência durável");
});
it("AC-8302: sessão autenticada define o operador e ignora cabeçalho administrativo forjado", async () => {
  const auth = createInMemoryAccountAuth();
  const session = await auth.register({
    displayName: "Pessoa FICTÍCIA",
    email: "support@example.test",
    password: "senha sintética forte"
  });
  for (const recipient of [reviewer, session.account.userId]) {
    const app = createApi({
      membershipRepository: createDevelopmentIdentityRepository(),
      accountAuth: auth,
      supportChatStore: createInMemorySupportChatStore(),
      supportRecipientUserId: recipient,
      supportPolicy: {
        dataPolicyRevision: "synthetic-only",
        allowedUserIds: [session.account.userId],
        expiresAt: new Date(Date.now() + 3600000).toISOString()
      },
      syntheticSupportReview: true
    });
    try {
      expect(
        (
          await app.inject({
            url: "/v1/support/inbox",
            headers: { "x-development-user-id": recipient }
          })
        ).statusCode
      ).toBe(401);
      const headers = {
        cookie: `conselheiro_session=${session.token}`,
        "x-development-user-id": reviewer
      };
      expect((await app.inject({ url: "/v1/support/inbox", headers })).statusCode).toBe(
        recipient === session.account.userId ? 200 : 403
      );
      expect((await app.inject({ url: "/v1/support/capability", headers })).json().canReview).toBe(
        recipient === session.account.userId
      );
    } finally {
      await app.close();
    }
  }
});
