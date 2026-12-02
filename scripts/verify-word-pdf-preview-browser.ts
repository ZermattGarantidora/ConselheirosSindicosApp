import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import { syntheticWordPreview } from "../tests/fixtures/word-preview.js";
import { createSyntheticElectionMinutesPdf } from "../tests/fixtures/synthetic-pdfs.js";

const modulePath = process.env.ALVITRA_TEST_PLAYWRIGHT_MODULE;
if (!modulePath) throw new Error("Informe o módulo Playwright já instalado para esta verificação.");
const { chromium } = await import(pathToFileURL(resolve(modulePath)).href);
const converted = process.argv.includes("--converted");
const pdf = converted
  ? await readFile(resolve(".local/document-preview-verification/FICTICIO-duas-paginas.pdf"))
  : createSyntheticElectionMinutesPdf();
const word = syntheticWordPreview();
const output = resolve(`.local/document-preview-browser/${process.pid}`);
await mkdir(output, { recursive: true });
const workspace = process.cwd().replaceAll("\\", "/");
await writeFile(
  resolve(output, "index.html"),
  '<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/entry.tsx"></script></body></html>'
);
await writeFile(
  resolve(output, "entry.tsx"),
  `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{DocumentViewer}from'/@fs/${workspace}/apps/web/DocumentViewer.tsx';import'/@fs/${workspace}/apps/web/styles.css';window.previewUrls={created:[],revoked:[]};const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);URL.createObjectURL=b=>{const u=create(b);window.previewUrls.created.push(u);return u};URL.revokeObjectURL=u=>{window.previewUrls.revoked.push(u);revoke(u)};function Fixture(){const[doc,setDoc]=useState(null);return <><button onClick={()=>setDoc({condominiumId:'synthetic-preview',documentVersionId:'word-a',title:'FICTICIO.docx',page:27})}>Abrir Word</button><button onClick={()=>setDoc({condominiumId:'synthetic-preview',documentVersionId:'pdf-a',title:'FICTICIO.pdf',page:2})}>Abrir PDF</button>{doc&&<DocumentViewer document={doc} headers={{'x-development-user-id':'synthetic-viewer'}} onClose={()=>setDoc(null)}/>}</>};createRoot(document.getElementById('root')).render(<Fixture/>);`
);
await build({
  configFile: false,
  envDir: false,
  root: output,
  plugins: [react()],
  cacheDir: resolve(output, "vite-cache"),
  build: { outDir: resolve(output, "dist"), emptyOutDir: false }
});
const browser = await chromium.launch({
  headless: true,
  ...(process.env.ALVITRA_TEST_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.ALVITRA_TEST_CHROMIUM_EXECUTABLE }
    : {})
});
const external: string[] = [],
  errors: string[] = [];
let failing = false,
  hold = false,
  release: (() => void) | undefined;
let notifyHeld: (() => void) | undefined;
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true
  });
  await context.route(
    "**/*",
    async (route: {
      request(): { url(): string };
      abort(): Promise<void>;
      continue(): Promise<void>;
      fulfill(input: {
        status: number;
        body: Buffer;
        contentType: string;
        headers?: Record<string, string>;
      }): Promise<void>;
    }) => {
      const url = new URL(route.request().url());
      if (
        ["data:", "blob:", "chrome-extension:"].includes(url.protocol) ||
        (["chrome:", "chrome-untrusted:"].includes(url.protocol) &&
          ["resources", "pdf"].includes(url.hostname))
      ) {
        await route.continue();
        return;
      }
      if (url.hostname !== "127.0.0.1") {
        external.push(`${url.protocol}//${url.hostname}`);
        await route.abort();
        return;
      }
      if (url.pathname.startsWith("/v1/")) {
        if (url.pathname.endsWith("/preview") && hold)
          await new Promise<void>((resolve) => {
            release = resolve;
            notifyHeld?.();
          });
        const failure = url.pathname.endsWith("/preview") && failing;
        const originalWord = url.pathname.includes("word-a") && url.pathname.endsWith("/file");
        await route.fulfill({
          status: failure ? 503 : 200,
          contentType: failure
            ? "application/json"
            : originalWord
              ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              : "application/pdf",
          body: failure
            ? Buffer.from('{"message":"FICTICIO: unavailable"}')
            : originalWord
              ? word
              : pdf,
          headers: { "cache-control": "private, no-store" }
        });
        return;
      }
      const file = resolve(
        output,
        "dist",
        url.pathname === "/" ? "index.html" : `.${url.pathname}`
      );
      const dist = resolve(output, "dist");
      assert.ok(file.startsWith(dist + "/") || file.startsWith(dist + "\\"));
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
    }
  );
  const page = await context.newPage();
  page.on("pageerror", (error: Error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:65500/");
  await page.getByRole("button", { name: "Abrir Word", exact: true }).click();
  const frame = page.getByTitle("PDF do Word: FICTICIO.docx", { exact: true });
  await frame.waitFor();
  // Chromium's PDF plugin paints after the iframe has been attached.
  await page.waitForTimeout(1_000);
  assert.match(
    await frame.getAttribute("src"),
    /#page=1&view=FitH$/u,
    "Bloco 27 não é página 27 do PDF convertido."
  );
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Baixar original", exact: true }).click();
  const downloaded = await download;
  assert.equal(downloaded.suggestedFilename(), "FICTICIO.docx");
  assert.deepEqual(await readFile(await downloaded.path()), word);
  const pdfDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: "Baixar PDF", exact: true }).click();
  const downloadedPdf = await pdfDownload;
  assert.equal(downloadedPdf.suggestedFilename(), "FICTICIO.pdf");
  assert.deepEqual(await readFile(await downloadedPdf.path()), pdf);
  await page.screenshot({ path: resolve(output, "word-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const box = await frame.boundingBox();
  assert.ok(box && box.height > 400 && box.width <= 390);
  await page.screenshot({ path: resolve(output, "word-mobile.png"), fullPage: true });
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
  assert.equal(
    await page.evaluate("window.previewUrls.created.length"),
    await page.evaluate("window.previewUrls.revoked.length")
  );
  await page.getByRole("button", { name: "Abrir PDF", exact: true }).click();
  const direct = page.getByTitle("PDF completo: FICTICIO.pdf", { exact: true });
  await direct.waitFor();
  assert.match(await direct.getAttribute("src"), /#page=2&view=FitH$/u);
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
  failing = true;
  await page.getByRole("button", { name: "Abrir Word", exact: true }).click();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.getByRole("link", { name: "Baixar original", exact: true }).count(), 1);
  failing = false;
  await page.getByRole("button", { name: "Tentar novamente", exact: true }).click();
  await frame.waitFor();
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
  hold = true;
  const heldStarted = new Promise<void>((resolve) => {
    notifyHeld = resolve;
  });
  await page.getByRole("button", { name: "Abrir Word", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Preparando PDF" }).waitFor();
  await heldStarted;
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
  release?.();
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.equal(
    await page.evaluate("window.previewUrls.created.length"),
    await page.evaluate("window.previewUrls.revoked.length")
  );
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  await writeFile(
    resolve(output, "result.json"),
    JSON.stringify(
      {
        syntheticOnly: true,
        realConversion: converted,
        wordPreview: true,
        originalDownloadUnchanged: true,
        pdfClick: true,
        citationBlockNotPage: true,
        mobile: true,
        retry: true,
        cancellation: true,
        urlsRevoked: true,
        externalRequests: external.length
      },
      null,
      2
    )
  );
  console.log(
    `Visualizador verificado em desktop/celular, PDF ao clicar, download, erro, retry e cancelamento: ${output}`
  );
} finally {
  release?.();
  await browser.close();
}
