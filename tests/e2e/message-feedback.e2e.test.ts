import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { messageFeedbackHarness, syntheticReviewer } from "../fixtures/message-feedback.js";
import { createApi } from "../../apps/api/app/create-api.js";
import { createInMemoryAccountAuth } from "../../apps/api/identity/account-auth.js";
import { createDevelopmentIdentityRepository } from "../../apps/api/identity/development-identity-repository.js";

describe("fluxo HTTP de relatos privados — Spec 082", () => {
  it("reutiliza answers e cobre falas auxiliares e histórico com vínculo exato", async () => {
    const h = await messageFeedbackHarness(),
      headers = { "x-development-user-id": "sindico-demo" };
    try {
      for (const entry of h.entries) {
        const message = entry.messages[1]!,
          body = {
            scope: h.scope,
            entryId: entry.id,
            messageId: message.id,
            requestId: randomUUID(),
            classification: "incomplete",
            comment: "FICTÍCIO. Explicar o próximo passo."
          };
        const url =
          message.kind === "question_answer"
            ? `/v1/condominiums/alameda/answers/${message.id}/feedback`
            : `/v1/chat/messages/${message.id}/feedback`;
        const response = await h.app.inject({ method: "POST", url, headers, payload: body });
        expect(response.statusCode).toBe(201);
        expect(response.json()).toMatchObject({
          entryId: entry.id,
          messageId: message.id,
          durable: false
        });
        const read = await h.app.inject({
          method: "GET",
          url: `/v1/chat/messages/${message.id}/feedback?${new URLSearchParams({ scope: JSON.stringify(h.scope), entryId: entry.id })}`,
          headers
        });
        expect(read.json().feedback.feedbackId).toBe(response.json().feedbackId);
        const repeat = await h.app.inject({ method: "POST", url, headers, payload: body });
        expect(repeat.json().feedbackId).toBe(response.json().feedbackId);
      }
      const inbox = await h.app.inject({
        method: "GET",
        url: "/v1/chat/feedback-inbox",
        headers: { "x-development-user-id": syntheticReviewer }
      });
      expect(inbox.statusCode).toBe(200);
      expect(inbox.headers["cache-control"]).toBe("no-store");
      expect(inbox.json().reports).toHaveLength(4);
      expect(inbox.body).not.toContain("Mensagem privada sintética");
      expect(inbox.body).not.toContain("sindico-demo");
      expect(inbox.json().reports[0]).not.toHaveProperty("userId");
    } finally {
      await h.app.close();
    }
  });
  it("nega mensagem de usuário, outro usuário/chat/tenant, referência falsa e associação revogada", async () => {
    const h = await messageFeedbackHarness(),
      headers = { "x-development-user-id": "sindico-demo" },
      entry = h.entries[0]!;
    try {
      const url = `/v1/chat/messages/${entry.messages[1]!.id}/feedback`,
        payload = {
          entryId: entry.id,
          scope: h.scope,
          classification: "incorrect",
          comment: "FICTÍCIO. Erro.",
          requestId: randomUUID()
        };
      for (const [patch, actor, path] of [
        [{}, undefined, url],
        [{}, "morador-alameda-demo", url],
        [{ scope: { ...h.scope, condominiumId: "bosque" } }, "sindico-demo", url],
        [{ scope: { ...h.scope, chatId: randomUUID() } }, "sindico-demo", url],
        [{ entryId: randomUUID() }, "sindico-demo", url],
        [{}, "sindico-demo", `/v1/chat/messages/${entry.messages[0]!.id}/feedback`]
      ] as const) {
        const response = await h.app.inject({
          method: "POST",
          url: path,
          headers: actor ? { "x-development-user-id": actor } : {},
          payload: { ...payload, ...patch }
        });
        expect([401, 403, 404]).toContain(response.statusCode);
      }
      expect(
        (
          await h.app.inject({
            method: "POST",
            url,
            headers,
            payload: { ...payload, comment: " " }
          })
        ).statusCode
      ).toBe(400);
      h.revoke();
      expect((await h.app.inject({ method: "POST", url, headers, payload })).statusCode).toBe(403);
      expect(await h.feedback.inbox(syntheticReviewer)).toHaveLength(0);
    } finally {
      await h.app.close();
    }
  });
  it("caixa exige sessão e ignora cabeçalho administrativo forjado", async () => {
    const auth = createInMemoryAccountAuth(),
      account = await auth.register({
        displayName: "Pessoa FICTÍCIA",
        email: "feedback@example.test",
        password: "senha sintética forte"
      });
    const app = createApi({
      membershipRepository: createDevelopmentIdentityRepository(),
      accountAuth: auth,
      feedbackReviewerUserId: syntheticReviewer
    });
    try {
      expect(
        (
          await app.inject({
            method: "GET",
            url: "/v1/chat/feedback-inbox",
            headers: { "x-development-user-id": syntheticReviewer }
          })
        ).statusCode
      ).toBe(401);
      const headers = {
        cookie: `conselheiro_session=${account.token}`,
        "x-development-user-id": syntheticReviewer
      };
      expect(
        (await app.inject({ method: "GET", url: "/v1/chat/feedback-inbox", headers })).statusCode
      ).toBe(403);
      expect(
        (await app.inject({ method: "GET", url: "/v1/chat/feedback-capability", headers })).json()
      ).toEqual({ canReview: false, reportsEnabled: true });
    } finally {
      await app.close();
    }
    const reviewer = createApi({
      membershipRepository: createDevelopmentIdentityRepository(),
      accountAuth: auth,
      feedbackReviewerUserId: account.account.userId
    });
    try {
      expect(
        (
          await reviewer.inject({
            method: "GET",
            url: "/v1/chat/feedback-inbox",
            headers: { cookie: `conselheiro_session=${account.token}` }
          })
        ).statusCode
      ).toBe(200);
    } finally {
      await reviewer.close();
    }
  });
});
