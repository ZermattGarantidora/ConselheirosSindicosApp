import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import { createApi } from "../apps/api/app/create-api.js";
import { createDevelopmentIdentityRepository } from "../apps/api/identity/development-identity-repository.js";
import { createInMemorySupportChatStore } from "../apps/api/support/support-chat.js";

const modulePath = process.env.ALVITRA_TEST_PLAYWRIGHT_MODULE;
type LocalBrowserRoute = {
  request(): {
    url(): string;
    method(): string;
    headers(): Record<string, string>;
    postDataBuffer(): Buffer | null;
  };
  abort(): Promise<void>;
  fulfill(options: {
    status: number;
    headers?: Record<string, string>;
    body: Buffer;
    contentType?: string;
  }): Promise<void>;
};
if (!modulePath) throw new Error("Informe Playwright já instalado; nenhum download é feito.");
const { chromium } = await import(pathToFileURL(resolve(modulePath)).href);
const reviewer = "99999999-9999-4999-8999-999999999999";
const app = createApi({
  now: () => new Date("2026-12-01T12:00:00.000Z"),
  membershipRepository: createDevelopmentIdentityRepository(),
  supportChatStore: createInMemorySupportChatStore(),
  supportRecipientUserId: reviewer,
  supportPolicy: {
    dataPolicyRevision: "synthetic-only",
    allowedUserIds: ["sindico-demo"],
    expiresAt: "2026-12-02T23:59:59.000Z"
  },
  syntheticSupportReview: true
});
const output = resolve(`.local/support-chat/browser-${process.pid}`);
await mkdir(output, { recursive: true });
const workspace = process.cwd().replaceAll("\\", "/");
await writeFile(
  resolve(output, "index.html"),
  '<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/entry.tsx"></script></body></html>'
);
await writeFile(
  resolve(output, "entry.tsx"),
  `import React from'react';import{createRoot}from'react-dom/client';import{SupportChat}from'/@fs/${workspace}/apps/web/SupportChat.tsx';import'/@fs/${workspace}/apps/web/styles.css';const reviewer=location.search==='?reviewer';createRoot(document.getElementById('root')).render(<SupportChat headers={{'x-development-user-id':reviewer?'${reviewer}':'sindico-demo'}} condominiumId='alameda' reviewer={reviewer} onClose={()=>document.getElementById('root').textContent='Conversa principal'}/>);`
);
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let diagnose: (() => Promise<void>) | undefined;
try {
  await build({
    configFile: false,
    envDir: false,
    root: output,
    plugins: [react()],
    cacheDir: resolve(output, "vite-cache"),
    build: { outDir: resolve(output, "dist"), emptyOutDir: false }
  });
  browser = await chromium.launch({
    headless: true,
    ...(process.env.ALVITRA_TEST_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.ALVITRA_TEST_CHROMIUM_EXECUTABLE }
      : {})
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  let loseNextAck = false,
    writes = 0;
  const external: string[] = [],
    errors: string[] = [];
  await context.route("**/*", async (route: LocalBrowserRoute) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.hostname !== "127.0.0.1") {
      external.push(url.origin);
      await route.abort();
      return;
    }
    if (url.pathname.startsWith("/v1/")) {
      const response = await app.inject({
        method: request.method() as "GET" | "POST",
        url: url.pathname + url.search,
        headers: request.headers(),
        ...(request.postDataBuffer() ? { payload: request.postDataBuffer() } : {})
      });
      if (request.method() === "POST") {
        writes++;
        if (loseNextAck) {
          loseNextAck = false;
          await route.abort();
          return;
        }
      }
      await route.fulfill({
        status: response.statusCode,
        headers: Object.fromEntries(
          Object.entries(response.headers)
            .filter(([, v]) => v !== undefined)
            .map(([k, v]) => [k, String(v)])
        ),
        body: response.rawPayload
      });
      return;
    }
    const file = resolve(output, "dist", url.pathname === "/" ? "index.html" : `.${url.pathname}`);
    assert.ok(
      file.startsWith(resolve(output, "dist") + "/") ||
        file.startsWith(resolve(output, "dist") + "\\")
    );
    await route.fulfill({
      status: 200,
      contentType:
        (
          { ".html": "text/html", ".js": "application/javascript", ".css": "text/css" } as Record<
            string,
            string
          >
        )[extname(file)] ?? "application/octet-stream",
      body: await readFile(file)
    });
  });
  const participant = await context.newPage(),
    operator = await context.newPage();
  diagnose = async () => {
    await participant.screenshot({ path: resolve(output, "failure.png"), fullPage: true });
    await writeFile(
      resolve(output, "failure-dom.json"),
      JSON.stringify(
        await participant.evaluate(() => ({
          text: document.body.textContent,
          labels: [...document.querySelectorAll("label")].map((l) => l.textContent),
          textareas: [...document.querySelectorAll("textarea")].map((t) => ({
            value: t.value,
            disabled: t.disabled,
            outer: t.outerHTML
          }))
        })),
        null,
        2
      )
    );
  };
  for (const page of [participant, operator])
    page.on("pageerror", (e: Error) => errors.push(e.message));
  await participant.goto("http://127.0.0.1:65500/");
  const field = participant.getByLabel("Mensagem ao suporte", { exact: true });
  await field.fill("FICTÍCIO. Preciso de ajuda para abrir uma fonte.");
  assert.equal(writes, 0, "Typing must not send.");
  await participant.getByRole("button", { name: "Enviar mensagem", exact: true }).click();
  await participant
    .getByRole("status")
    .filter({ hasText: "Mensagem recebida nesta demonstração" })
    .waitFor();
  await participant.screenshot({
    path: resolve(output, "participant-desktop.png"),
    fullPage: true
  });
  await operator.goto("http://127.0.0.1:65500/?reviewer");
  await operator.getByRole("button", { name: /^Atendimento / }).click();
  await operator
    .getByLabel("Mensagem ao participante", { exact: true })
    .fill("FICTÍCIO. Abra o original e confira o formato.");
  await operator.getByRole("button", { name: "Enviar mensagem", exact: true }).click();
  await operator
    .getByRole("status")
    .filter({ hasText: "Mensagem recebida nesta demonstração" })
    .waitFor();
  await participant.getByRole("button", { name: "Atualizar mensagens", exact: true }).click();
  await participant
    .getByText("FICTÍCIO. Abra o original e confira o formato.", { exact: true })
    .waitFor();
  await operator.screenshot({ path: resolve(output, "operator-desktop.png"), fullPage: true });
  loseNextAck = true;
  await field.fill("FICTÍCIO. Envio com confirmação de rede perdida.");
  await participant.getByRole("button", { name: "Enviar mensagem", exact: true }).click();
  await participant
    .getByRole("alert")
    .filter({ hasText: "Não foi possível confirmar o envio" })
    .waitFor();
  assert.equal(await field.inputValue(), "FICTÍCIO. Envio com confirmação de rede perdida.");
  await participant.getByRole("button", { name: "Tentar enviar novamente", exact: true }).click();
  await participant
    .getByRole("status")
    .filter({ hasText: "Mensagem recebida nesta demonstração" })
    .waitFor();
  await participant.getByRole("button", { name: "Atualizar mensagens", exact: true }).click();
  await participant
    .getByText("FICTÍCIO. Envio com confirmação de rede perdida.", { exact: true })
    .waitFor();
  assert.equal(
    await participant.getByRole("list", { name: "Mensagens do suporte" }).locator("li").count(),
    3
  );
  await participant.setViewportSize({ width: 390, height: 844 });
  await participant.screenshot({ path: resolve(output, "participant-mobile.png"), fullPage: true });
  assert.equal(
    await participant.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false
  );
  await participant.getByRole("button", { name: "Voltar à Alvitra" }).click();
  await participant.getByText("Conversa principal", { exact: true }).waitFor();
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  assert.equal(writes, 4);
  const result = {
    passed: true,
    syntheticOnly: true,
    providerCalls: 0,
    externalRequests: external.length,
    typingDoesNotSend: true,
    humanReply: true,
    lostAckReplay: true,
    noDuplicateMessages: true,
    desktopAndMobile: true,
    activationAuthorized: false
  };
  await writeFile(resolve(output, "result.json"), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ ...result, output }));
} catch (error) {
  await diagnose?.();
  throw error;
} finally {
  await browser?.close();
  await app.close();
}
