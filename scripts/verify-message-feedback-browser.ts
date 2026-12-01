import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import { messageFeedbackHarness, syntheticReviewer } from "../tests/fixtures/message-feedback.js";

const modulePath = process.env.ALVITRA_TEST_PLAYWRIGHT_MODULE;
if (!modulePath)
  throw new Error("Informe Playwright já instalado; não há instalação ou rede neste ensaio.");
const { chromium } = await import(pathToFileURL(resolve(modulePath)).href);
const h = await messageFeedbackHarness(),
  output = resolve(`.local/message-feedback/browser-${process.pid}`);
await mkdir(output, { recursive: true });
const workspace = process.cwd().replaceAll("\\", "/");
await writeFile(
  resolve(output, "index.html"),
  '<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/entry.tsx"></script></body></html>'
);
await writeFile(
  resolve(output, "entry.tsx"),
  `import React from'react';import{createRoot}from'react-dom/client';import{App}from'/@fs/${workspace}/apps/web/App.tsx';import{FeedbackInbox}from'/@fs/${workspace}/apps/web/FeedbackInbox.tsx';import'/@fs/${workspace}/apps/web/styles.css';createRoot(document.getElementById('root')).render(location.search==='?review'?<FeedbackInbox headers={{'x-development-user-id':${JSON.stringify(syntheticReviewer)}}} onClose={()=>location.href='/'}/>:<App/>);`
);
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let diagnose: (() => Promise<void>) | undefined;
type BrowserRequest = {
  url(): string;
  method(): string;
  headers(): Record<string, string>;
  postDataBuffer(): Buffer | null;
};
type BrowserRoute = {
  request(): BrowserRequest;
  abort(): Promise<void>;
  continue(): Promise<void>;
  fulfill(value: unknown): Promise<void>;
};
async function injectRoute(route: BrowserRoute) {
  const request = route.request(),
    url = new URL(request.url()),
    body = request.postDataBuffer();
  const response = await h.app.inject({
    method: request.method() as "GET" | "POST",
    url: url.pathname + url.search,
    headers: request.headers(),
    ...(body ? { payload: body } : {})
  });
  const headers = Object.fromEntries(
    Object.entries(response.headers)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, Array.isArray(value) ? value.join(", ") : String(value)])
  );
  return route.fulfill({ status: response.statusCode, headers, body: response.rawPayload });
}
try {
  await build({
    configFile: false,
    envDir: false,
    root: output,
    plugins: [react()],
    cacheDir: resolve(output, "vite-cache"),
    base: "/",
    build: { outDir: resolve(output, "dist"), emptyOutDir: false }
  });
  // Origem fictícia: todos os recursos são servidos por fulfill/inject, sem socket HTTP.
  const target = "http://127.0.0.1:65500/";
  browser = await chromium.launch({
    headless: true,
    ...(process.env.ALVITRA_TEST_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.ALVITRA_TEST_CHROMIUM_EXECUTABLE }
      : {})
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const external: string[] = [],
    errors: string[] = [];
  await context.route("**/*", async (route: BrowserRoute) => {
    const url = new URL(route.request().url());
    if (
      !["127.0.0.1", "localhost"].includes(url.hostname) &&
      !["data:", "blob:"].includes(url.protocol)
    ) {
      external.push(url.origin);
      await route.abort();
    } else if (["127.0.0.1", "localhost"].includes(url.hostname)) {
      if (url.pathname.startsWith("/v1/")) return injectRoute(route);
      const file = resolve(
        output,
        "dist",
        url.pathname === "/" ? "index.html" : `.${url.pathname}`
      );
      assert(file.startsWith(resolve(output, "dist")));
      const contentType =
        (
          {
            ".html": "text/html",
            ".js": "application/javascript",
            ".css": "text/css",
            ".svg": "image/svg+xml"
          } as Record<string, string>
        )[extname(file)] ?? "application/octet-stream";
      try {
        await route.fulfill({ contentType, body: await readFile(file) });
      } catch {
        await route.fulfill({ status: 404, body: "" });
      }
    } else await route.continue();
  });
  const page = await context.newPage();
  diagnose = async () => {
    await writeFile(resolve(output, "failure.html"), await page.content());
    await page.screenshot({ path: resolve(output, "failure.png"), fullPage: true });
  };
  page.on("pageerror", (error: Error) => errors.push(error.message));
  // Somente a entrada visual usa sessão sintética; autenticação real tem E2E separado.
  await page.route("**/v1/runtime", async (route: { fulfill(value: unknown): Promise<void> }) =>
    route.fulfill({
      json: { aiProvider: "local", authMode: "development", accessCodeEnabled: true }
    })
  );
  await page.route(
    "**/v1/access/session",
    async (route: { fulfill(value: unknown): Promise<void> }) =>
      route.fulfill({ json: { userId: "sindico-demo" } })
  );
  await page.addInitScript(() =>
    localStorage.setItem(
      "alvitra.demo.profile.sindico-demo",
      JSON.stringify({
        completed: true,
        managerName: "Pessoa Fictícia",
        condominiums: [{ condominiumId: "alameda", name: "Alameda", unitCount: 10 }]
      })
    )
  );
  async function openHistory() {
    await page.getByRole("button", { name: "Abrir conversas", exact: true }).click();
    const oldChat = page.getByRole("button", { name: "FICTÍCIO. Relatos", exact: true });
    if (!(await oldChat.isVisible())) {
      await page.locator(".condominium-directory-item").first().click();
    }
    await oldChat.click();
    await page.getByRole("button", { name: "Incompleto", exact: true }).first().waitFor();
    await page.waitForFunction(
      () => document.querySelectorAll(".message-feedback button:not(:disabled)").length >= 12
    );
  }
  await page.goto(target);
  await openHistory();
  const ratings = page.getByRole("region", { name: "Avaliar mensagem", exact: true });
  assert.equal(await ratings.count(), 4);
  let writes = 0;
  let drop = true;
  const attempts: string[] = [];
  await page.route("**/feedback", async (route: BrowserRoute) => {
    if (route.request().method() === "POST") {
      writes++;
      attempts.push(JSON.parse(route.request().postDataBuffer()!.toString()).requestId);
      if (drop) {
        drop = false;
        const request = route.request(),
          url = new URL(request.url());
        await h.app.inject({
          method: "POST",
          url: url.pathname,
          headers: request.headers(),
          payload: request.postDataBuffer()!
        });
        await route.abort();
        return;
      }
    }
    await injectRoute(route);
  });
  await ratings.first().getByRole("button", { name: "Incompleto", exact: true }).click();
  const field = ratings.first().getByLabel("O que aconteceu?", { exact: true });
  await field.fill("FICTÍCIO. Rascunho cancelado.");
  assert.equal(writes, 0);
  await ratings.first().getByRole("button", { name: "Cancelar", exact: true }).click();
  assert.equal(writes, 0);
  await ratings.first().getByRole("button", { name: "Incorreto", exact: true }).click();
  const comment = 'FICTÍCIO. Falta explicar a exceção. <img src=x onerror="alert(1)">';
  await field.fill(comment);
  await ratings.first().getByRole("button", { name: "Enviar relato", exact: true }).click();
  await ratings.first().getByRole("alert").waitFor();
  assert.equal(await field.inputValue(), comment);
  await ratings.first().getByRole("button", { name: "Enviar relato", exact: true }).click();
  await ratings.first().getByRole("status").filter({ hasText: "Relato salvo" }).waitFor();
  assert.equal(attempts[0], attempts[1]);
  assert.equal((await h.feedback.inbox(syntheticReviewer)).length, 1);
  await ratings.nth(1).getByRole("button", { name: "Correto", exact: true }).click();
  await ratings.nth(1).getByRole("status").filter({ hasText: "Avaliação salva" }).waitFor();
  assert.equal((await h.feedback.inbox(syntheticReviewer)).length, 1);
  await page.reload();
  await openHistory();
  assert.equal(
    await ratings
      .first()
      .getByRole("button", { name: "Incorreto", exact: true })
      .getAttribute("aria-pressed"),
    "true"
  );
  assert.equal(
    await ratings
      .nth(1)
      .getByRole("button", { name: "Correto", exact: true })
      .getAttribute("aria-pressed"),
    "true"
  );
  assert.equal(
    await ratings
      .last()
      .getByRole("button", { name: "Incorreto", exact: true })
      .getAttribute("aria-pressed"),
    "false"
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await ratings.first().getByRole("button", { name: "Incompleto", exact: true }).click();
  await field.fill("FICTÍCIO. Não transportar.");
  const sendBox = await ratings
    .first()
    .getByRole("button", { name: "Enviar relato", exact: true })
    .boundingBox();
  assert(sendBox && sendBox.y >= 0 && sendBox.y + sendBox.height <= 844);
  await page.screenshot({ path: resolve(output, "relato-mobile.png"), fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.getByRole("button", { name: "Abrir conversas", exact: true }).click();
  await page.getByRole("button", { name: "+ Nova conversa", exact: true }).click();
  assert.equal(await page.getByLabel("O que aconteceu?", { exact: true }).count(), 0);
  await page.goto(`${target}?review`);
  await page.getByRole("article", { name: "Relato recebido" }).waitFor();
  assert.equal(await page.getByRole("article", { name: "Relato recebido" }).count(), 1);
  assert.equal(await page.locator(".feedback-inbox img").count(), 0);
  assert((await page.locator(".feedback-inbox").innerText()).includes(comment));
  assert(
    !(await page.locator(".feedback-inbox").innerText()).includes("Mensagem privada sintética")
  );
  await page.screenshot({ path: resolve(output, "recepcao-mobile.png"), fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  await writeFile(
    resolve(output, "result.json"),
    JSON.stringify(
      {
        status: "passed",
        messages: 4,
        writes,
        reports: 1,
        externalRequests: 0,
        viewports: [1280, 390]
      },
      null,
      2
    )
  );
  console.log(`Fluxo de avaliação aprovado no navegador. Evidências: ${output}`);
} catch (error) {
  await diagnose?.();
  throw error;
} finally {
  await browser?.close();
  await h.app.close();
}
