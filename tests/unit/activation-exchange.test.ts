import { randomBytes, randomUUID } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { completeActivationExchange } from "../../apps/api/identity/activation-exchange.js";
import { createInMemoryAccountSecurityBundle } from "../../apps/api/identity/in-memory-account-security.js";
import { createTotpCode } from "../../apps/api/identity/account-security-crypto.js";

async function fixture() {
  const { accountAuth, accountSecurity } = createInMemoryAccountSecurityBundle();
  const login = {
    email: "mfa@example.test",
    password: randomBytes(32).toString("hex"),
    deviceLabel: "Fixture"
  };
  const registration = await accountSecurity.register({ ...login, displayName: "Pessoa Fictícia" });
  await accountSecurity.confirmEmail(registration.action.token);
  const first = await accountSecurity.login(login);
  if (first.mfaRequired) throw new Error("Fixture inválida");
  const setup = await accountSecurity.beginMfaSetup(first.token);
  await accountSecurity.enableMfa(first.token, createTotpCode(setup.secret));
  const challenged = await accountSecurity.login(login);
  if (!challenged.mfaRequired) throw new Error("Desafio esperado");
  const query = vi.fn(),
    auth = { logout: vi.fn((token: string) => accountAuth.logout(token)) };
  const input = {
    invitationId: randomUUID(),
    attempt: "TESTAR",
    factor: createTotpCode(setup.secret),
    challengeId: challenged.challengeId
  };
  const dependencies = {
    security: accountSecurity,
    auth,
    database: { query },
    activationKey: randomBytes(32)
  };
  return { input, dependencies, first, accountAuth, query };
}
describe("troca futura para contas com MFA já ativo", () => {
  it("usa a identidade do desafio e devolve a sessão forte após o consumo", async () => {
    const f = await fixture();
    f.query.mockResolvedValue({ rows: [{ consumed: true }] });
    const session = await completeActivationExchange(f.dependencies, f.input);
    expect(session?.account.userId).toBe(f.first.account.userId);
    expect(f.query.mock.calls[0]?.[1]).toEqual([
      f.input.invitationId,
      f.first.account.userId,
      expect.any(Buffer),
      expect.stringMatching(/^[a-f0-9]{64}$/)
    ]);
    expect((await f.accountAuth.authenticate(session!.token))?.userId).toBe(f.first.account.userId);
    expect(f.dependencies.auth.logout).not.toHaveBeenCalled();
  });
  it.each(["negado", "falha"])("revoga só a nova sessão se o banco retorna %s", async (mode) => {
    const f = await fixture();
    if (mode === "negado") f.query.mockResolvedValue({ rows: [{ consumed: false }] });
    else f.query.mockRejectedValue(new Error("falha sintética"));
    const result = completeActivationExchange(f.dependencies, f.input);
    if (mode === "negado") await expect(result).resolves.toBeUndefined();
    else await expect(result).rejects.toThrow("falha sintética");
    const token = f.dependencies.auth.logout.mock.calls[0]![0];
    expect(await f.accountAuth.authenticate(token)).toBeUndefined();
    expect((await f.accountAuth.authenticate(f.first.token))?.userId).toBe(f.first.account.userId);
  });
  it("não apresenta o convite ao banco sem desafio autenticado", async () => {
    const f = await fixture();
    await expect(
      completeActivationExchange(f.dependencies, {
        ...f.input,
        challengeId: randomBytes(32).toString("hex")
      })
    ).rejects.toThrow();
    expect(f.query).not.toHaveBeenCalled();
  });
});
