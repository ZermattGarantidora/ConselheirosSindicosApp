import { completeActivationExchange } from "../apps/api/identity/activation-exchange.ts";
import { activationAttemptDigest } from "../apps/api/identity/activation-digest.ts";

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../apps/api/app/create-api.ts";
import { createLocalAccessCodeService } from "../apps/api/identity/local-access-code-store.ts";
import { createDevelopmentIdentityRepository } from "../apps/api/identity/development-identity-repository.ts";
import { createInMemoryAccountSecurityBundle } from "../apps/api/identity/in-memory-account-security.ts";
import { createTotpCode } from "../apps/api/identity/account-security-crypto.ts";
import { buildSync } from "../node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/lib/main.js";
import { chromium, request } from "/opt/codex/cua_node/lib/node_modules/playwright/index.mjs";
async function run() {
  const dir = await mkdtemp(join(tmpdir(), "holder-local-"));
  const device = await createLocalAccessCodeService(dir);
  const registry = createDevelopmentIdentityRepository(),
    bundle = createInMemoryAccountSecurityBundle();
  const email = "holder@example.invalid",
    password = "synthetic fixture password";
  const registration = await bundle.accountSecurity.register({
    email,
    password,
    displayName: "Titular fictício"
  });
  await bundle.accountSecurity.confirmEmail(registration.action.token);
  const first = await bundle.accountSecurity.login({ email, password, deviceLabel: "fixture" });
  assert.ok(!first.mfaRequired);
  const setup = await bundle.accountSecurity.beginMfaSetup(first.token);
  const { recoveryCodes } = await bundle.accountSecurity.enableMfa(
    first.token,
    createTotpCode(setup.secret)
  );
  const id = first.account.userId,
    condo = "condominio-teste";
  registry.createTestCondominium({ userId: id, condominiumId: condo, name: "Condomínio fictício" });
  const attested = new Set<string>();
  const activated = new Set<string>();
  const activationKey = Buffer.alloc(32, 7);
  const invitationId = "00000000-0000-4000-8000-000000000001",
    attempt = "TESTAB";
  const digest = activationAttemptDigest(activationKey, invitationId, attempt)!;
  let validUntil = 0;
  const database = {
    async query(_sql: string, [invite, user, verifier]: [string, string, Buffer]) {
      const consumed =
        invite === invitationId &&
        user === id &&
        validUntil > Date.now() &&
        !activated.has(user) &&
        digest.equals(verifier);
      if (consumed) activated.add(user);
      return { rows: [{ consumed }] };
    }
  };
  let clock = new Date();
  let resetToken = "";
  const accountSecurity = {
    ...bundle.accountSecurity,
    async completeMfaChallenge(challengeId: string, factor: string) {
      const session = await bundle.accountSecurity.completeMfaChallenge(challengeId, factor);
      attested.add(session.token);
      return session;
    }
  };
  const authenticateHolder = async (token: string) => {
    if (!attested.has(token)) return undefined;
    const user = await bundle.accountAuth.authenticate(token, clock);
    return user && activated.has(user.userId) && registry.listTestCondominiums(user.userId).length
      ? user
      : undefined;
  };
  const app = createApi({
    accountAuth: bundle.accountAuth,
    accountSecurity,
    authenticateHolder,
    activationExchange: (input) =>
      completeActivationExchange(
        { security: accountSecurity, auth: bundle.accountAuth, database, activationKey },
        input
      ),
    accountActionDelivery: {
      channel: "development_preview",
      async deliver(action) {
        if (action.purpose === "reset_password") resetToken = action.token;
        return {};
      }
    },
    setupMessageGateway: {
      generate: async () => ({ output: { answer: "Como prefere ser chamado?" } })
    },
    accessCodeAuth: device,
    membershipRepository: registry,
    condominiumDirectory: {
      listAuthorized: async (userId) => registry.listTestCondominiums(userId)
    },
    developmentMembershipRegistry: registry,
    secureCookies: false
  });
  const js = buildSync({
    entryPoints: ["apps/web/main.tsx"],
    bundle: true,
    write: false,
    outdir: "out",
    jsx: "automatic",
    define: { "import.meta.env.DEV": "true", "process.env.NODE_ENV": '"production"' }
  }).outputFiles.find((f) => f.path.endsWith(".js"))!.text;
  for (const path of ["/", "/titular", "/titular/chat"])
    app.get(path, (_, reply) =>
      reply.type("text/html").send('<div id="root"></div><script src="/bundle.js"></script>')
    );
  app.get("/bundle.js", (_, reply) => reply.type("application/javascript").send(js));
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  const browser = await chromium.launch({
    executablePath: "../stage2-browser/chromium",
    args: ["--no-sandbox", "--disable-gpu", "--no-zygote", "--single-process"]
  });
  try {
    const page = await browser.newPage();
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === base ? route.continue() : route.abort()
    );
    async function activate() {
      await page.goto(base + "/titular?convite=" + invitationId);
      await page.getByLabel("E-mail").fill(email);
      await page.getByLabel("Senha", { exact: true }).fill(password);
      await page.getByText("Continuar").click();
      await page.getByLabel("Código do segundo fator").fill(createTotpCode(setup.secret));
      await page.getByLabel("Código do convite").fill(attempt);
      const response = page.waitForResponse((r) =>
        r.url().endsWith("/v1/auth/activation/complete")
      );
      await page.getByRole("button", { name: "Verificar" }).click();
      return (await response).status();
    }
    assert.equal(await activate(), 401);
    validUntil = Date.now() + 120000;
    assert.equal(await activate(), 200);
    await page.getByText("Abrir meu chat").waitFor();
    await page.getByRole("button", { name: "Sair da conta" }).click();
    assert.equal(await activate(), 401);
    await page.goto(base);
    await page.getByText("Já ativei minha conta").click();
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha", { exact: true }).fill(password);
    await page.getByText("Continuar").click();
    await page.getByLabel("Código do segundo fator").fill(createTotpCode(setup.secret));
    await page.getByRole("button", { name: "Verificar" }).click();
    await page.getByText("Titular fictício").waitFor();

    const bootstrap = page.waitForResponse((r) => r.url().endsWith("/v1/chat/bootstrap"));
    await page.getByText("Abrir meu chat").click();
    const result = await bootstrap;
    assert.equal(result.status(), 200);
    assert.equal((await result.json()).condominiumId, condo);
    await page.locator("textarea").first().waitFor({ timeout: 5000 });
    await page.reload();
    await page.locator("textarea").first().waitFor({ timeout: 5000 });
    const route = base + "/v1/chat/bootstrap";
    assert.equal((await page.request.get(base + "/v1/access/session")).status(), 401);
    assert.ok(!(await page.context().cookies()).some((c) => c.name === "alvitra_device"));
    assert.equal(
      (
        await page.request.get(base + "/v1/condominiums/other/history", {
          headers: { "x-alvitra-session": "holder" }
        })
      ).status(),
      403
    );
    assert.equal(await authenticateHolder(first.token), undefined);
    const legacyContext = await request.newContext();
    try {
      const legacyId = "sindico-demo";
      const synthetic = await device.provision(legacyId);
      const response = await legacyContext.post(base + "/v1/access/login", {
        data: { code: synthetic }
      });
      assert.equal(response.status(), 200);
      assert.equal(
        (await (await legacyContext.get(base + "/v1/access/session")).json()).userId,
        legacyId
      );
      assert.equal(
        (await legacyContext.get(route, { headers: { "x-alvitra-session": "holder" } })).status(),
        401
      );
      assert.equal((await legacyContext.post(base + "/v1/access/logout")).status(), 204);
    } finally {
      await legacyContext.dispose();
    }
    const original = clock;
    clock = new Date(clock.getTime() + 1000 * 86400000);
    assert.equal(
      (await page.request.get(route, { headers: { "x-alvitra-session": "holder" } })).status(),
      401
    );
    clock = original;
    activated.delete(id);
    assert.equal(
      (await page.request.get(route, { headers: { "x-alvitra-session": "holder" } })).status(),
      401
    );
    activated.add(id);
    assert.equal((await page.request.post(base + "/v1/auth/logout")).status(), 204);
    assert.equal(
      (await page.request.get(route, { headers: { "x-alvitra-session": "holder" } })).status(),
      401
    );
    await page.goto(base + "/titular");
    await page.getByText("Esqueci minha senha").click();
    await page.getByLabel("E-mail").fill(email);
    await page.getByText("Solicitar recuperação").click();
    await page.getByText("Se a conta puder ser recuperada, enviaremos as instruções.").waitFor();
    assert.ok(resetToken);
    await page.goto(base + "/titular?reset_password=" + encodeURIComponent(resetToken));
    await page.getByLabel("Nova senha").fill("nova senha sintetica de teste");
    await page.getByText("Salvar senha").click();
    await page.getByText("Senha atualizada. Entre com a nova senha.").waitFor();
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha", { exact: true }).fill("nova senha sintetica de teste");
    await page.getByText("Continuar").click();
    await page.getByLabel("Código do segundo fator").waitFor();
    await page.getByLabel("Código do segundo fator").fill(recoveryCodes[0]!);
    await page.getByRole("button", { name: "Verificar" }).click();
    await page.getByText("Abrir meu chat").click();
    await page.locator("textarea").first().waitFor();
    registry.leaveTestCondominium(id, condo);
    assert.equal(
      (await page.request.get(route, { headers: { "x-alvitra-session": "holder" } })).status(),
      401
    );
    console.log(
      "PASS primeiro acesso por convite sintético válido, expirado e reutilizado (repositório mock); Chromium real + Fastify oficial: login/MFA, bootstrap e recarga, isolamento, revogação de vínculo, expiração, logout, entrada legada e recuperação em memória com novo desafio MFA."
    );
  } finally {
    await browser.close();
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
