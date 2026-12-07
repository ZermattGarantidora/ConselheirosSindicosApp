import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { serveSyntheticBrowser } from "./synthetic-browser-fixture.js";
import { siteFlowsBrowserFixture } from "../tests/fixtures/site-flows-browser.js";

const modulePath = process.env.ALVITRA_TEST_PLAYWRIGHT_MODULE;
if (!modulePath) throw new Error("Informe Playwright local existente; sem instalação ou rede.");
const { chromium } = await import(pathToFileURL(resolve(modulePath)).href);
const output = resolve(
  process.env.ALVITRA_TEST_SITE_FLOWS_OUTPUT ?? `.local/site-flows/browser-${process.pid}`
);
await mkdir(output, { recursive: true });
const workspace = process.cwd().replaceAll("\\", "/");
await writeFile(
  resolve(output, "index.html"),
  '<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"></head><body><div id="root"></div><script type="module" src="/entry.tsx"></script></body></html>'
);
await writeFile(
  resolve(output, "entry.tsx"),
  `import React from'react';import{createRoot}from'react-dom/client';import{App}from'/@fs/${workspace}/apps/web/App.tsx';import'/@fs/${workspace}/apps/web/styles.css';createRoot(document.getElementById('root')).render(<App/>);`
);
const external: string[] = [],
  errors: string[] = [],
  pdfRuntimeResources: string[] = [],
  results: unknown[] = [];
const browser = await chromium.launch({
  headless: true,
  ...(process.env.ALVITRA_TEST_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.ALVITRA_TEST_CHROMIUM_EXECUTABLE }
    : {})
});
try {
  for (const scenario of [
    "new",
    "setup-ack",
    "pending",
    "revoked",
    "existing",
    "restore-failure"
  ] as const) {
    const h = siteFlowsBrowserFixture(
      scenario === "revoked"
        ? "pending"
        : scenario === "restore-failure"
          ? "existing"
          : scenario === "setup-ack"
            ? "new"
            : scenario
    );
    h.state.failSessionRead = scenario === "restore-failure";
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      acceptDownloads: true
    });
    await serveSyntheticBrowser(
      {
        route: (pattern, handler) =>
          context.route(pattern, async (route: Parameters<typeof handler>[0]) => {
            const url = new URL(route.request().url());
            if (
              (url.protocol === "chrome-extension:" &&
                url.hostname === "mhjfbmdgcfjbbpaeojofohoefgiehjai") ||
              (url.protocol === "chrome:" && url.hostname === "resources") ||
              (url.protocol === "chrome-untrusted:" && url.hostname === "pdf")
            ) {
              pdfRuntimeResources.push(url.href);
              return route.continue();
            }
            return handler(route);
          })
      },
      h.http,
      output,
      external
    );
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on("pageerror", (error: Error) => errors.push(error.message));
    const composer = page.getByRole("textbox", { name: "Mensagem para a Alvitra", exact: true });
    try {
      await page.goto("http://127.0.0.1:65500/");
      if (scenario === "restore-failure") {
        await page
          .getByText("Não foi possível retomar seu acesso agora. Tente novamente.", { exact: true })
          .waitFor();
        assert.equal(h.state.session, true);
        await page.getByRole("button", { name: "Tentar retomar acesso", exact: true }).click();
      }
      if (scenario === "new" || scenario === "setup-ack") {
        await page
          .getByLabel("Código de acesso", { exact: true })
          .fill("FICTICIO00000000000000000000000000");
        await page.getByRole("button", { name: "Entrar", exact: true }).click();
        await page
          .getByText("Código de acesso inválido. Confira o código fornecido pela equipe.", {
            exact: true
          })
          .waitFor();
        assert.equal(h.state.session, false);
        h.state.rateLimitLogin = true;
        await page.getByRole("button", { name: "Entrar", exact: true }).click();
        await page
          .getByText("Muitas tentativas. Aguarde alguns minutos e tente novamente.", {
            exact: true
          })
          .waitFor();
        assert.equal(h.state.session, false);
        h.state.rateLimitLogin = false;
        h.state.rejectLogin = false;
        await page.getByRole("button", { name: "Entrar", exact: true }).click();
        await page.getByText("FICTÍCIO. Como você prefere ser chamado?", { exact: true }).waitFor();
        h.state.failSetupTurn = scenario === "new";
        h.state.loseSetupAck = scenario === "setup-ack";
        await composer.fill("Pessoa Fictícia");
        await page.getByRole("button", { name: "Enviar mensagem", exact: true }).click();
        await page
          .getByText(
            scenario === "new"
              ? "FICTÍCIO. Serviço temporariamente indisponível."
              : "Não foi possível confirmar a resposta. Tente enviar novamente.",
            { exact: true }
          )
          .waitFor();
        assert.equal(await composer.inputValue(), "Pessoa Fictícia");
        for (const [text, reply] of [
          ["Pessoa Fictícia", "FICTÍCIO. Quantos condomínios administra?"],
          ["Um", "FICTÍCIO. Qual o nome do condomínio?"],
          ["FICTÍCIO. Novo condomínio", "FICTÍCIO. Quantas unidades?"],
          ["Dez", "FICTÍCIO. Cadastro confirmado."]
        ]) {
          await composer.fill(text!);
          await page.getByRole("button", { name: "Enviar mensagem", exact: true }).click();
          await page.getByText(reply!, { exact: true }).waitFor();
        }
        assert.deepEqual(h.state.creations, [{ name: "FICTÍCIO. Novo condomínio", unitCount: 10 }]);
        const stages = h.state.requests
          .filter((r) => r.path.endsWith("/setup-turn"))
          .map((r) => r.body?.stage);
        assert.deepEqual(stages, [
          "manager_name",
          "manager_name",
          "condominium_count",
          "condominium_name",
          "unit_count"
        ]);
        const nameAttempts = h.state.requests.filter(
          (r) => r.path.endsWith("/setup-turn") && r.body?.stage === "manager_name"
        );
        assert(nameAttempts[0]?.requestId);
        assert.equal(nameAttempts[0]?.requestId, nameAttempts[1]?.requestId);
        assert.deepEqual(nameAttempts[0]?.body, nameAttempts[1]?.body);
        assert.equal(
          await page
            .locator(".messages .user-message")
            .filter({ hasText: /^Pessoa Fictícia$/u })
            .count(),
          1
        );
        assert.equal(
          h.state.setupReceipts.size,
          4,
          "ACK incerto não cria uma quinta intenção confirmada no stub."
        );
        assert.equal(
          h.state.requests.filter((r) => r.path.endsWith("/setup-history") && r.method === "POST")
            .length,
          1
        );
      } else if (scenario === "pending" || scenario === "revoked") {
        await page
          .getByText("FICTÍCIO. Quantos condomínios você administra?", { exact: true })
          .waitFor();
        const journal = structuredClone(h.state.setup);
        h.state.revoked = scenario === "revoked";
        await page.getByRole("button", { name: "Abrir conversas", exact: true }).click();
        await page.locator(".condominium-directory-item").click();
        if (scenario === "revoked") {
          await page.getByText("FICTÍCIO. Acesso revogado.", { exact: true }).waitFor();
          assert.equal(await page.locator(".chat-history-item").count(), 0);
          assert.deepEqual(h.state.setup, journal);
        } else {
          await page
            .getByRole("button", { name: "FICTÍCIO. Conversa anterior", exact: true })
            .click();
          await page
            .getByText("FICTÍCIO. Resposta original preservada.", { exact: true })
            .waitFor();
          assert.equal(
            await page
              .getByText("FICTÍCIO. Quantos condomínios você administra?", { exact: true })
              .count(),
            0
          );
          assert.equal(await page.locator(".message-feedback").count(), 2);
          const writesBefore = h.state.requests.filter((r) => r.method === "POST");
          assert.equal(writesBefore.length, 0, "Escolha/histórico não geram fala ou criação.");
          await page.screenshot({
            path: resolve(output, "history-existing-with-pending-setup.png"),
            fullPage: true
          });
          await page
            .getByRole("button", { name: "Visualizar FICTICIO-site.pdf", exact: true })
            .click();
          const viewer = page.getByRole("dialog", {
            name: "Documento completo: FICTICIO-site.pdf",
            exact: true
          });
          await viewer.getByRole("link", { name: "Baixar original", exact: true }).waitFor();
          assert.match(await viewer.locator("iframe").getAttribute("src"), /#page=1&view=FitH$/u);
          await page.screenshot({
            path: resolve(output, "authorized-pdf-viewer.png"),
            fullPage: true
          });
          const downloadEvent = page.waitForEvent("download");
          await viewer.getByRole("link", { name: "Baixar original", exact: true }).click();
          const download = await downloadEvent;
          const downloaded = await readFile(await download.path());
          assert.equal(
            createHash("sha256").update(downloaded).digest("hex"),
            createHash("sha256").update(h.pdf).digest("hex")
          );
          await viewer.getByRole("button", { name: "Fechar", exact: true }).click();
          await page
            .locator(".message-feedback")
            .last()
            .getByRole("button", { name: "Correto", exact: true })
            .click();
          await page.getByText("Avaliação salva.", { exact: true }).waitFor();
          assert.equal(h.state.feedbackPosts.length, 1);
          assert.equal(h.state.feedbackPosts[0]?.messageId, "synthetic-old-answer:assistant");
          assert.deepEqual(h.state.feedbackPosts[0]?.scope, {
            kind: "chat",
            condominiumId: h.condominiumId,
            chatId: h.chatId
          });
          await page.getByRole("button", { name: "Abrir conversas", exact: true }).click();
          await page.getByRole("button", { name: /Todos os condomínios$/u }).click();
          await page
            .getByRole("button", { name: "Continuar configuração pela conversa", exact: true })
            .click();
          await page
            .getByText("FICTÍCIO. Quantos condomínios você administra?", { exact: true })
            .waitFor();
          assert.equal(
            await page
              .getByText("FICTÍCIO. Resposta original preservada.", { exact: true })
              .count(),
            0
          );
          assert.deepEqual(h.state.setup, journal);
          assert.equal(
            h.state.requests.filter(
              (r) => /setup-(turn|message|history)$/u.test(r.path) && r.method === "POST"
            ).length,
            0
          );
        }
        assert.deepEqual(h.state.creations, []);
      } else {
        await composer.waitFor();
        await page.getByText("FICTÍCIO. Bem-vinda de volta.", { exact: true }).waitFor();
        await page.getByRole("button", { name: "Abrir conversas", exact: true }).click();
        await page
          .getByRole("button", { name: "FICTÍCIO. Conversa anterior", exact: true })
          .click();
        await page.getByText("FICTÍCIO. Resposta original preservada.", { exact: true }).waitFor();
        await page.getByRole("button", { name: "Abrir menu da conta", exact: true }).click();
        await page.getByRole("button", { name: "Perfil", exact: true }).click();
        await page.getByText("Não foi possível carregar seu código.", { exact: true }).waitFor();
        await page
          .locator(".profile-access-code")
          .getByRole("button", { name: "Tentar novamente", exact: true })
          .click();
        await page.getByLabel("Seu código de acesso", { exact: true }).waitFor();
        assert.equal(
          await page.getByLabel("Seu código de acesso", { exact: true }).inputValue(),
          "AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-0000-1111"
        );
        await page.getByLabel("Aparência", { exact: true }).selectOption("dark");
        assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
        await page.screenshot({ path: resolve(output, "profile-dark.png"), fullPage: true });
        await page.reload();
        await page.getByText("FICTÍCIO. Bem-vinda de volta.", { exact: true }).waitFor();
        assert.equal(h.state.requests.filter((r) => r.path === "/v1/access/login").length, 0);
        assert.deepEqual(h.state.creations, []);
        await page.getByRole("button", { name: "Abrir menu da conta", exact: true }).click();
        await page.getByRole("button", { name: "Perfil", exact: true }).click();
        await page.getByRole("button", { name: "Sair da conta", exact: true }).click();
        await page
          .getByText("Não foi possível sair da conta. Tente novamente.", { exact: true })
          .waitFor();
        assert.equal(h.state.session, true);
        await page.getByRole("button", { name: "Sair da conta", exact: true }).click();
        await page.getByLabel("Código de acesso", { exact: true }).waitFor();
        assert.equal(h.state.session, false);
        assert.equal(h.state.requests.filter((r) => r.path === "/v1/access/logout").length, 2);
      }
      assert.deepEqual(h.state.unexpected, []);
      await page.screenshot({ path: resolve(output, `${scenario}.png`), fullPage: true });
      results.push({
        scenario,
        requests: h.state.requests.map(({ method, path }) => ({ method, path })),
        creations: h.state.creations.length,
        feedbackPosts: h.state.feedbackPosts.length,
        fileReads: h.state.fileReads
      });
    } catch (error) {
      await writeFile(
        resolve(output, "failure.json"),
        JSON.stringify(
          {
            scenario,
            error: String(error),
            requests: h.state.requests,
            unexpected: h.state.unexpected,
            errors,
            external
          },
          null,
          2
        )
      );
      await writeFile(resolve(output, "failure.html"), await page.content());
      await page.screenshot({ path: resolve(output, "failure.png"), fullPage: true });
      throw error;
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  await writeFile(
    resolve(output, "result.json"),
    JSON.stringify(
      {
        syntheticOnly: true,
        reactApp: true,
        browserVersion: browser.version(),
        transport: "explicit-http-stubs-route-fulfill",
        externalAiCalls: 0,
        externalRequests: external,
        pdfRuntimeResources,
        pageErrors: errors,
        actualServerOrSqlValidated: false,
        scenarios: results
      },
      null,
      2
    )
  );
  console.log(
    JSON.stringify({
      output,
      scenarios: results.length,
      browserVersion: browser.version(),
      syntheticOnly: true
    })
  );
} finally {
  await browser.close();
}
