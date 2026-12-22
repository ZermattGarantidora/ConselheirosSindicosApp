import { expect, it, vi } from "vitest";
import { createApi } from "../../apps/api/app/create-api.js";
import { createDevelopmentIdentityRepository } from "../../apps/api/identity/development-identity-repository.js";
import { createInMemoryAccountSecurityBundle } from "../../apps/api/identity/in-memory-account-security.js";
import type { AccessCodeService } from "../../apps/api/identity/access-code.js";

it("recupera entrega inicial interrompida apenas com reenvio explícito vinculado à reserva e ao orçamento compartilhado", async () => {
  const reservation = "00000000-0000-4000-8000-000000000001";
  const email = "convidado@example.invalid";
  const headers = { "x-alvitra-registration": "invited", "x-alvitra-invite": reservation };
  const input = {
    displayName: "Convidado fictício",
    email,
    password: "senha sintética somente para teste"
  };
  const bundle = createInMemoryAccountSecurityBundle();
  let remaining = 3;
  const deliveries: string[] = [];
  const app = createApi({
    ...bundle,
    membershipRepository: createDevelopmentIdentityRepository(),
    accessCodeAuth: { authenticate: vi.fn() } as unknown as AccessCodeService,
    authenticateHolder: async () => undefined,
    activationExchange: async () => undefined,
    reserveInvitedRegistration: async (id, recipient) => {
      if (id !== reservation || email !== recipient || remaining === 0) return false;
      --remaining;
      return true;
    },
    accountActionDelivery: {
      channel: "external_email",
      async deliver(action) {
        deliveries.push(action.token);
        if (deliveries.length === 1) throw Error("falha de transporte sintética");
        return {};
      }
    }
  });
  const post = (path: string, recipient: string, requestHeaders: Record<string, string>) =>
    app.inject({
      method: "POST",
      url: "/v1/auth/" + path,
      headers: requestHeaders,
      payload: { email: recipient }
    });
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const registration = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      headers,
      payload: input
    });
    expect(registration.statusCode).toBe(202);
    expect(registration.json()).toEqual({ verificationRequired: true });
    expect(deliveries).toHaveLength(1);
    expect(remaining).toBe(2);
    const resend = (recipient: string, requestHeaders: Record<string, string> = headers) =>
      post("verify-email/request", recipient, requestHeaders);
    const replies = [
      await resend(email, {}),
      await resend(email, { "x-alvitra-invite": "00000000-0000-4000-8000-000000000002" }),
      await resend("outra@example.invalid")
    ];
    expect(deliveries).toHaveLength(1);
    expect(remaining).toBe(2);
    replies.push(await resend(email));
    expect(deliveries).toHaveLength(2);
    expect(deliveries[0]).not.toBe(deliveries[1]);
    expect(remaining).toBe(1);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/auth/verify-email/confirm",
          payload: { token: deliveries[1] }
        })
      ).statusCode
    ).toBe(204);
    replies.push(await resend(email), await resend(email));
    expect(deliveries).toHaveLength(2);
    expect(remaining).toBe(0);
    for (const reply of replies) {
      expect(reply.statusCode).toBe(202);
      expect(reply.json()).toEqual({
        message: "Se a conta puder ser verificada, enviaremos as instruções."
      });
    }
  } finally {
    warning.mockRestore();
    await app.close();
  }
});
