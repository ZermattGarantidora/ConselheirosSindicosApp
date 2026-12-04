import assert from "node:assert/strict";
import { mkdir, utimes, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  serveSyntheticBrowser,
  type SyntheticBrowserRequest
} from "./synthetic-browser-fixture.js";
import {
  browserUploadBase,
  browserUploadSha,
  largeUploadBrowserFixture
} from "../tests/fixtures/large-upload-browser.js";

const modulePath = process.env.ALVITRA_TEST_PLAYWRIGHT_MODULE;
if (!modulePath)
  throw new Error(
    "Informe Playwright já instalado; este ensaio não instala serviços ou dependências."
  );
const { chromium } = await import(pathToFileURL(resolve(modulePath)).href);
const output = resolve(
  process.env.ALVITRA_TEST_LARGE_UPLOAD_OUTPUT ??
    `.local/large-upload-browser/browser-${process.pid}`
);
await mkdir(output, { recursive: true });
const workspace = process.cwd().replaceAll("\\", "/");
await writeFile(
  resolve(output, "index.html"),
  '<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/entry.tsx"></script></body></html>'
);
await writeFile(
  resolve(output, "entry.tsx"),
  `import React from'react';import{createRoot}from'react-dom/client';import{App}from'/@fs/${workspace}/apps/web/App.tsx';import'/@fs/${workspace}/apps/web/styles.css';createRoot(document.getElementById('root')).render(<App/>);`
);

type BrowserRoute = { request(): SyntheticBrowserRequest; abort(): Promise<void> };
type UploadAudit = {
  wholeBlobReads: number;
  wholeFileReads: number;
  wholeDigests: number;
  selections: { name: string; size: number; lastModified: number }[];
};
declare global {
  interface Window {
    __largeUploadAudit: UploadAudit;
  }
}
const results: unknown[] = [],
  external: string[] = [],
  pageErrors: string[] = [];
const browser = await chromium.launch({
  headless: true,
  ...(process.env.ALVITRA_TEST_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.ALVITRA_TEST_CHROMIUM_EXECUTABLE }
    : {})
});
async function until(condition: () => boolean, message: string) {
  const start = Date.now();
  while (!condition() && Date.now() - start < 10_000)
    await new Promise((done) => setTimeout(done, 25));
  assert(condition(), message);
}
async function files(fixture: ReturnType<typeof largeUploadBrowserFixture>, name: string) {
  const first = resolve(output, name, "a", "FICTICIO-grande.pdf"),
    second = resolve(output, name, "b", "FICTICIO-grande.pdf");
  for (const [file, content] of [
    [first, fixture.original],
    [second, fixture.changed]
  ] as const) {
    await mkdir(resolve(file, ".."), { recursive: true });
    await writeFile(file, content);
    const modified = new Date("2026-12-01T12:00:00.000Z");
    await utimes(file, modified, modified);
  }
  return { first, second };
}

try {
  for (const scenario of ["expired", "race-ack", "race-error", "cancel"] as const) {
    const fixture = largeUploadBrowserFixture(),
      paths = await files(fixture, scenario);
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addInitScript(
      ({ maximum }: { maximum: number }) => {
        const audit: UploadAudit = {
          wholeBlobReads: 0,
          wholeFileReads: 0,
          wholeDigests: 0,
          selections: []
        };
        window.__largeUploadAudit = audit;
        const arrayBuffer = Blob.prototype.arrayBuffer;
        Blob.prototype.arrayBuffer = function () {
          if (this.size > maximum) {
            audit.wholeBlobReads++;
            throw new Error("Synthetic: whole Blob read forbidden");
          }
          return arrayBuffer.call(this);
        };
        for (const name of [
          "readAsArrayBuffer",
          "readAsDataURL",
          "readAsText",
          "readAsBinaryString"
        ] as const) {
          const original = FileReader.prototype[name];
          FileReader.prototype[name] = function (blob: Blob) {
            if (blob.size > maximum) {
              audit.wholeFileReads++;
              throw new Error("Synthetic: whole FileReader read forbidden");
            }
            return original.call(this, blob);
          };
        }
        const digest = crypto.subtle.digest.bind(crypto.subtle);
        crypto.subtle.digest = (algorithm, data) => {
          if (data.byteLength > maximum) {
            audit.wholeDigests++;
            throw new Error("Synthetic: whole digest forbidden");
          }
          return digest(algorithm, data);
        };
        document.addEventListener(
          "change",
          (event) => {
            const input = event.target;
            if (input instanceof HTMLInputElement && input.type === "file")
              audit.selections.push(
                ...Array.from(input.files ?? [], (file) => ({
                  name: file.name,
                  size: file.size,
                  lastModified: file.lastModified
                }))
              );
          },
          true
        );
      },
      { maximum: 25 * 1024 * 1024 }
    );
    await serveSyntheticBrowser(context, fixture.http, output, external);
    let releaseUpload: (() => void) | undefined;
    let expectedAbort = false;
    await context.route(
      `**${browserUploadBase}`,
      async (route: BrowserRoute & { fallback(): Promise<void> }) => {
        if (route.request().method() !== "POST") return route.fallback();
        fixture.accept(route.request());
        if (scenario === "cancel")
          await new Promise<void>((done) => {
            releaseUpload = done;
          });
        try {
          await route.abort();
        } catch (error) {
          if (!expectedAbort) throw error;
        }
      }
    );
    const page = await context.newPage();
    page.on("pageerror", (error: Error) => pageErrors.push(error.message));
    try {
      await page.goto("http://127.0.0.1:65500/");
      const composer = page.getByRole("textbox", { name: "Mensagem para a Alvitra", exact: true });
      await composer.waitFor();
      await until(() => fixture.state.unexpected.length === 0, "Inicialização conhecida");
      await composer.fill("Compare este arquivo quando a leitura terminar.");
      const input = page.locator('input[type="file"]').first();
      if (scenario === "expired") {
        fixture.state.capability = "expired";
        await input.setInputFiles(paths.first);
        await page.getByText(/FICTICIO-grande.pdf: o limite é 25 MB/u).waitFor();
        assert.equal(
          await composer.inputValue(),
          "Compare este arquivo quando a leitura terminar."
        );
        assert.equal(fixture.state.posts.length, 0);
        assert.equal(await page.locator(".composer-attachment").count(), 0);
      } else {
        if (scenario === "race-ack" || scenario === "race-error") {
          fixture.state.deferCapabilities = true;
          await input.setInputFiles(paths.first);
          await until(
            () => fixture.state.capabilities.length === 1,
            "Primeira capacidade pendente"
          );
          await input.setInputFiles(paths.second);
          await until(() => fixture.state.capabilities.length === 2, "Segunda capacidade pendente");
          fixture.state.capabilities[1]!();
          await page.locator(".composer-attachment").waitFor();
          fixture.state.capabilities[0]!(scenario === "race-error" ? "disabled" : "available");
          fixture.state.deferCapabilities = false;
          fixture.expected.sha256 = browserUploadSha(fixture.changed);
        } else await input.setInputFiles(paths.first);
        const send = page.getByRole("button", {
          name: "Enviar documento selecionado",
          exact: true
        });
        await send.waitFor();
        await page.waitForFunction(
          () => !document.querySelector<HTMLButtonElement>(".send-button")?.disabled
        );
        assert.equal(await page.getByText(/FICTICIO-grande.pdf: o limite é 25 MB/u).count(), 0);
        assert.equal(await page.locator(".composer-attachment").count(), 1);
        await send.click();
        await until(() => fixture.state.posts.length === 1, "File binário recebido pelo stub");
        if (scenario === "cancel") {
          expectedAbort = true;
          await page
            .getByRole("button", { name: "Cancelar envio ou acompanhamento", exact: true })
            .click();
          await page.waitForFunction(
            () =>
              !document.querySelector<HTMLTextAreaElement>(
                'textarea[aria-label="Mensagem para a Alvitra"]'
              )?.disabled
          );
          releaseUpload?.();
        }
        await page.waitForFunction(
          () =>
            document.querySelector<HTMLTextAreaElement>(
              'textarea[aria-label="Mensagem para a Alvitra"]'
            )?.value === "Compare este arquivo quando a leitura terminar."
        );
        assert.equal(fixture.state.receiptReads.length, 0);
        await page
          .getByRole("button", { name: "Enviar documento selecionado", exact: true })
          .click();
        await until(
          () => fixture.state.receiptReads.length === 1,
          "Reconciliação antes de repetir POST"
        );
        await page
          .getByText("Leitura precisa de revisão ou confirmação", { exact: true })
          .waitFor();
        await page.waitForFunction(
          () =>
            !document.querySelector<HTMLTextAreaElement>(
              'textarea[aria-label="Mensagem para a Alvitra"]'
            )?.disabled
        );
        assert.equal(
          await composer.inputValue(),
          "Compare este arquivo quando a leitura terminar."
        );
        if (scenario === "race-ack" || scenario === "race-error") {
          await page
            .getByText(
              "O recebimento do arquivo ainda não foi confirmado. Tente novamente para conferir o estado deste envio.",
              { exact: true }
            )
            .waitFor();
          assert.equal(await page.getByText("Failed to fetch", { exact: true }).count(), 0);
        }
        assert.equal(fixture.state.posts.length, 1);
        assert.equal(await page.locator(".composer-attachment").count(), 0);
      }
      const audit = await page.evaluate(() => window.__largeUploadAudit);
      assert(
        audit.selections.every(
          (file: UploadAudit["selections"][number]) => file.size > 25 * 1024 * 1024
        )
      );
      if (scenario === "race-ack" || scenario === "race-error") {
        assert.equal(audit.selections.length, 2);
        assert.deepEqual(
          audit.selections[0],
          audit.selections[1],
          "Reseleção usa exatamente a mesma metadata"
        );
      }
      assert.equal(audit.wholeBlobReads + audit.wholeFileReads + audit.wholeDigests, 0);
      assert.deepEqual(fixture.state.questionWrites, []);
      assert.deepEqual(fixture.state.unexpected, []);
      await page.screenshot({ path: resolve(output, `${scenario}.png`), fullPage: true });
      results.push({
        scenario,
        audit,
        posts: fixture.state.posts,
        receiptReads: fixture.state.receiptReads.length,
        questionWrites: 0,
        state: scenario === "expired" ? "rejected-default-25MiB" : "needs_review"
      });
    } catch (error) {
      await writeFile(
        resolve(output, "failure.json"),
        JSON.stringify(
          {
            scenario,
            unexpected: fixture.state.unexpected,
            pageErrors,
            external,
            error: String(error)
          },
          null,
          2
        )
      );
      await page
        .screenshot({ path: resolve(output, "failure.png"), fullPage: true })
        .catch(() => undefined);
      throw error;
    } finally {
      releaseUpload?.();
      await context.close();
    }
  }
  assert.deepEqual(external, []);
  assert.deepEqual(pageErrors, []);
  await writeFile(
    resolve(output, "result.json"),
    JSON.stringify(
      {
        syntheticOnly: true,
        browserVersion: browser.version(),
        reactApp: true,
        transport: "playwright-route-fulfill-http-stubs",
        localhostServerStarted: false,
        realHttpServerValidated: false,
        apiSqlOrOcrValidated: false,
        externalCalls: 0,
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
      reactApp: true,
      syntheticOnly: true,
      browserVersion: browser.version(),
      externalCalls: 0
    })
  );
} finally {
  await browser.close();
}
