import { describe, expect, it, vi } from "vitest";
import { createAccountActionDeliveryFromEnvironment as build } from "../../apps/api/identity/account-action-delivery.js";
import { createApi } from "../../apps/api/app/create-api.js";
import { createInMemoryAccountSecurityBundle } from "../../apps/api/identity/in-memory-account-security.js";
import { createDevelopmentIdentityRepository } from "../../apps/api/identity/development-identity-repository.js";

const email = "holder@example.invalid";
const config = {
  AUTH_EMAIL_DELIVERY: "resend",
  AUTH_PUBLIC_BASE_URL: "https://alvitra.example.invalid",
  AUTH_EMAIL_FROM: "contas@example.invalid",
  AUTH_EMAIL_ALLOWED_RECIPIENT: email,
  RESEND_API_KEY: "fixture-only"
};
const action = {
  email,
  purpose: "verify_email" as const,
  token: "synthetic-opaque-token",
  expiresAt: new Date()
};
describe("entrega HTTPS transacional da conta", () => {
  it("exige configuração completa, origem canônica HTTPS e um destinatário único", () => {
    for (const field of Object.keys(config).filter((k) => k !== "AUTH_EMAIL_DELIVERY"))
      expect(() => build({ ...config, [field]: "" })).toThrow();
    for (const url of [
      "http://alvitra.example.invalid",
      "https://alvitra.example.invalid/path",
      "https://name@alvitra.example.invalid",
      "https://alvitra.example.invalid/?x=1"
    ])
      expect(() => build({ ...config, AUTH_PUBLIC_BASE_URL: url })).toThrow();
  });
  it("emite o contrato Resend com chave idempotente por ação sem seguir redirects", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json({ id: "fixture" }));
    const delivery = build(config, send)!;
    expect(delivery.mfaEnrollmentAvailable).toBe(false);
    await expect(delivery.deliver({ ...action, email: "other@example.invalid" })).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    await delivery.deliver(action);
    await delivery.deliver(action);
    const [url, init] = send.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init?.method).toBe("POST");
    expect(init?.redirect).toBe("error");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer fixture-only");
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("idempotency-key")).toMatch(/^[0-9a-f]{64}$/);
    expect(new Headers(send.mock.calls[1]![1]?.headers).get("idempotency-key")).toBe(
      headers.get("idempotency-key")
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      from: config.AUTH_EMAIL_FROM,
      to: [email],
      subject: "Confirme seu e-mail na Alvitra",
      text: "Confirme seu e-mail na Alvitra pelo link abaixo.\n\nhttps://alvitra.example.invalid/titular#verify_email=synthetic-opaque-token"
    });
  });
  it("falha sem propagar corpo, destinatário, token ou segredo; uma tentativa por chamada", async () => {
    for (const reply of [
      () => new Response("sensitive fixture", { status: 429 }),
      () => Response.json({}),
      () => {
        throw new DOMException("sensitive fixture", "TimeoutError");
      }
    ]) {
      const send = vi.fn<typeof fetch>().mockImplementation(async () => reply());
      await expect(build(config, send)!.deliver(action)).rejects.toMatchObject({
        code: "temporarily_unavailable",
        message: "Entrega indisponível. Solicite um novo link de verificação."
      });
      expect(send).toHaveBeenCalledTimes(1);
    }
  });
  it("interrompe uma requisição pendente no prazo e não repete o POST", async () => {
    const send = vi.fn<typeof fetch>().mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("timeout de fixture")), {
            once: true
          });
        })
    );
    await expect(build(config, send)!.deliver(action)).rejects.toMatchObject({
      code: "temporarily_unavailable"
    });
    expect(send).toHaveBeenCalledTimes(1);
  }, 8000);
  it("reenvio explícito após falha no cadastro; confirmação, reset privado e novo login", async () => {
    let reject = true;
    const messages: string[] = [];
    const send = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      if (reject) return new Response("private", { status: 503 });
      messages.push(JSON.parse(String(init?.body)).text.split("\n\n")[1]);
      return Response.json({ id: "fixture" });
    });
    const app = createApi({
      ...createInMemoryAccountSecurityBundle(),
      membershipRepository: createDevelopmentIdentityRepository(),
      accountActionDelivery: build(config, send)!
    });
    const post = (path: string, payload: object) =>
      app.inject({
        method: "POST",
        url: "/v1/auth/" + path,
        headers: { host: "other.invalid" },
        payload
      });
    const token = (index: number, key: string) => {
      const u = new URL(messages[index]!);
      expect(u.origin).toBe(config.AUTH_PUBLIC_BASE_URL);
      return new URLSearchParams(u.hash.slice(1)).get(key);
    };
    try {
      const failed = await post("register", {
        email,
        displayName: "Fixture",
        password: "senha sintética inicial"
      });
      expect(failed.statusCode).toBe(503);
      expect(send).toHaveBeenCalledTimes(1);
      reject = false;
      const resent = await post("verify-email/request", { email });
      expect(resent.statusCode).toBe(202);
      expect(resent.json()).not.toHaveProperty("developmentActionUrl");
      expect(
        (await post("verify-email/confirm", { token: token(0, "verify_email") })).statusCode
      ).toBe(204);
      reject = true;
      const known = await post("password-reset/request", { email });
      const absent = await post("password-reset/request", { email: "no@example.invalid" });
      expect(known.statusCode).toBe(202);
      expect(absent.statusCode).toBe(202);
      expect(known.body).toBe(absent.body);
      reject = false;
      const accepted = await post("password-reset/request", { email });
      expect(accepted.body).toBe(absent.body);
      const password = "outra senha sintética";
      expect(
        (await post("password-reset/confirm", { token: token(1, "reset_password"), password }))
          .statusCode
      ).toBe(204);
      expect((await post("login", { email, password })).statusCode).toBe(200);
      expect(send).toHaveBeenCalledTimes(4);
    } finally {
      await app.close();
    }
  });
});
