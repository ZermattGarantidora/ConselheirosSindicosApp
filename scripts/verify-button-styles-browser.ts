import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const modulePath = process.env.ALVITRA_TEST_PLAYWRIGHT_MODULE;
if (!modulePath) throw new Error("Informe Playwright local já instalado; sem instalação ou rede.");
const { chromium } = await import(pathToFileURL(resolve(modulePath)).href);
const output = resolve(`.local/button-styles/browser-${process.pid}`);
await mkdir(output, { recursive: true });
const css = await readFile(process.env.ALVITRA_TEST_BUTTON_CSS ?? "apps/web/styles.css", "utf8");
const escapeHtml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
type Element = ts.JsxOpeningElement | ts.JsxSelfClosingElement;
function attributes(element: Element): string {
  return element.attributes.properties
    .flatMap((property) => {
      if (!ts.isJsxAttribute(property)) return [];
      const name = property.name.getText();
      if (!["className", "type", "aria-pressed"].includes(name)) return [];
      const initializer = property.initializer;
      const expression =
        initializer && ts.isJsxExpression(initializer) ? initializer.expression : undefined;
      const value =
        initializer && ts.isStringLiteral(initializer)
          ? initializer.text
          : expression && ts.isTemplateExpression(expression)
            ? expression.head.text +
              expression.templateSpans.map((span) => span.literal.text).join("")
            : expression && ts.isStringLiteral(expression)
              ? expression.text
              : "";
      return value ? [` ${name === "className" ? "class" : name}="${escapeHtml(value)}"`] : [];
    })
    .join("");
}

// Reproduz a ancestralidade HTML estática de cada declaração, incluindo ramos de erro
// e capacidades indisponíveis na sessão. Não executa handlers nem ativa essas capacidades.
const probes: { location: string; html: string }[] = [];
for (const file of (await readdir("apps/web")).filter((name) => name.endsWith(".tsx")).sort()) {
  const source = ts.createSourceFile(
    file,
    await readFile(resolve("apps/web", file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  function visit(node: ts.Node, parents: Element[]) {
    const element = ts.isJsxElement(node)
      ? node.openingElement
      : ts.isJsxSelfClosingElement(node)
        ? node
        : undefined;
    const tag = element?.tagName.getText(source);
    const intrinsic = element && tag && /^[a-z][a-z0-9-]*$/u.test(tag);
    if (intrinsic && tag === "button") {
      const line = source.getLineAndCharacterOfPosition(element.getStart(source)).line + 1;
      const html = parents.reduceRight(
        (inner, parent) => {
          const name = parent.tagName.getText(source);
          return `<${name}${attributes(parent)}${name === "dialog" ? " open" : ""}>${inner}</${name}>`;
        },
        `<button${attributes(element)}>Ação fictícia</button>`
      );
      probes.push({ location: `${file}:${line}`, html });
      return;
    }
    ts.forEachChild(node, (child) => visit(child, intrinsic ? [...parents, element] : parents));
  }
  visit(source, []);
}
assert(probes.length > 0, "Inventário de botões não pode ser vazio.");
const gallery = `
  <main id="gallery" style="padding:16px;display:grid;gap:16px;max-width:100%;">
    <section><h1>Ações contextuais</h1><button id="fallback">Tentar novamente</button>
      <button id="long-label">Carregar mais documentos autorizados deste condomínio fictício</button>
      <button id="disabled" disabled>Preparando documento...</button></section>
    <div class="audio-minutes-composer"><button>Preparar rascunho</button></div>
    <div class="document-authoring"><button>Gerar PDF confirmado</button></div>
    <section class="document-draft-composer"><header class="draft-heading"><div>
      <h2>Criar e revisar documentos</h2><p>Prepare o texto e confirme antes de gerar o PDF.</p>
      </div><button id="close">Fechar</button></header></section>
    <section style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;">
      <button id="login" class="login-entry-button">Entrar</button>
      <button id="send" class="send-button" aria-label="Enviar">↑</button>
      <button id="icon" class="account-menu-button" aria-label="Menu">☰</button>
      <button id="document" class="document-open-button">Documento fictício.pdf</button>
      <button id="logout" class="profile-option profile-sign-out">Sair da conta</button>
      <div class="message-feedback"><div class="feedback"><button id="rating" class="selected" aria-pressed="true">Correto</button></div></div>
    </section>
    <section class="account-menu" style="position:relative;inset:auto;width:100%;animation:none;">
      <button id="menu-profile" class="documents-profile-button">Perfil <span>›</span></button>
      <button id="menu-authoring" class="library-expand-button">Criar e revisar documentos <span>›</span></button>
      <button id="menu-library" class="library-expand-button">Melhor visualização <span>↗</span></button>
      <button id="menu-financial" class="library-expand-button">Balancetes <span>↗</span></button>
    </section>
  </main>`;
const browser = await chromium.launch({
  headless: true,
  ...(process.env.ALVITRA_TEST_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.ALVITRA_TEST_CHROMIUM_EXECUTABLE }
    : {})
});
try {
  const page = await browser.newPage();
  const external: string[] = [];
  await page.route(
    "**/*",
    async (route: { request(): { url(): string }; abort(): Promise<void> }) => {
      external.push(route.request().url());
      await route.abort();
    }
  );
  const failures: string[] = [];
  for (const theme of ["light", "dark"]) {
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.setContent(
        `<!doctype html><html lang="pt-BR" data-theme="${theme}"><head><meta charset="UTF-8"><style>${css}</style></head><body>${gallery}<div id="probes" style="position:fixed;visibility:hidden;pointer-events:none;inset:0;overflow:hidden;">${probes.map((probe, index) => `<div data-probe="${index}">${probe.html}</div>`).join("")}</div></body></html>`
      );
      const native = await page
        .locator("[data-probe] button")
        .evaluateAll((buttons: HTMLButtonElement[]) =>
          buttons.flatMap((button) => {
            const style = getComputedStyle(button);
            return style.borderTopStyle === "outset" ||
              (style.borderTopWidth !== "0px" && style.borderTopLeftRadius === "0px")
              ? [Number(button.closest("[data-probe]")!.getAttribute("data-probe"))]
              : [];
          })
        );
      failures.push(
        ...native.map((index: number) => `${theme}/${width}: ${probes[index]!.location}`)
      );
      if (native.length) continue;
      const styleOf = (selector: string) =>
        page.locator(selector).evaluate((element: HTMLElement) => {
          const style = getComputedStyle(element),
            rect = element.getBoundingClientRect();
          return {
            background: style.backgroundColor,
            color: style.color,
            border: style.borderTopWidth,
            radius: style.borderTopLeftRadius,
            padding: style.paddingLeft,
            cursor: style.cursor,
            opacity: style.opacity,
            outline: style.outlineStyle,
            outlineWidth: style.outlineWidth,
            width: rect.width,
            height: rect.height,
            textDecoration: style.textDecorationLine,
            fontSize: style.fontSize,
            borderColor: style.borderTopColor,
            margin: style.margin,
            display: style.display,
            justifyContent: style.justifyContent
          };
        });
      const initial = await styleOf("#fallback");
      assert.notEqual(initial.radius, "0px");
      assert.notEqual(initial.padding, "0px");
      assert.equal(initial.cursor, "pointer");
      await page.locator("#fallback").hover();
      await page.waitForTimeout(200);
      assert.notEqual((await styleOf("#fallback")).background, initial.background);
      await page.mouse.move(0, 0);
      await page.locator("#fallback").focus();
      assert.equal((await styleOf("#fallback")).outline, "solid");
      assert.notEqual((await styleOf("#fallback")).outlineWidth, "0px");
      const disabled = await styleOf("#disabled");
      assert.equal(disabled.cursor, "not-allowed");
      assert(Number(disabled.opacity) < 1);
      assert.equal(await page.locator("#disabled").isEnabled(), false);
      assert.equal((await styleOf("#login")).color, "rgb(255, 255, 255)");
      assert.equal((await styleOf("#send")).width, width === 320 ? 48 : 46);
      assert.equal((await styleOf("#icon")).width, width === 320 ? 38 : 40);
      assert.equal((await styleOf("#document")).border, "0px");
      assert.equal((await styleOf("#document")).padding, "0px");
      assert.equal((await styleOf("#document")).textDecoration, "underline");
      assert.equal((await styleOf("#logout")).background, "rgb(190, 62, 60)");
      assert.equal((await styleOf("#logout")).color, "rgb(255, 255, 255)");
      assert.equal((await styleOf("#rating")).border, "1px");
      assert.equal((await styleOf("#rating")).padding, "8px");
      const menuStyle = await styleOf("#menu-authoring");
      for (const selector of ["#menu-profile", "#menu-library", "#menu-financial"])
        assert.deepEqual(
          await styleOf(selector),
          menuStyle,
          `${selector} deve seguir o estilo dos demais itens do menu.`
        );
      await page.locator("#menu-profile").hover();
      const profileHover = await styleOf("#menu-profile");
      await page.locator("#menu-authoring").hover();
      assert.deepEqual(await styleOf("#menu-authoring"), profileHover);
      await page.mouse.move(0, 0);
      assert.equal(
        await page.locator("#close").evaluate((button: HTMLButtonElement) => {
          const range = document.createRange();
          range.selectNodeContents(button);
          return range.getClientRects().length;
        }),
        1,
        "Fechar deve permanecer em uma linha no cabeçalho do editor."
      );
      assert.equal(
        await page.evaluate(() => document.getElementById("gallery")!.scrollWidth <= innerWidth),
        true
      );
      await page.screenshot({ path: resolve(output, `${theme}-${width}.png`) });
      await page
        .locator(".account-menu")
        .first()
        .screenshot({ path: resolve(output, `menu-${theme}-${width}.png`) });
    }
  }
  await writeFile(
    resolve(output, "result.json"),
    JSON.stringify(
      {
        buttons: probes.length,
        files: new Set(probes.map((probe) => probe.location.split(":")[0])).size,
        themes: ["light", "dark"],
        widths: [320, 1280],
        failures,
        externalRequests: external.length
      },
      null,
      2
    )
  );
  assert.deepEqual(external, []);
  assert.deepEqual(failures, [], "Botões ainda apresentam borda nativa ou sem acabamento.");
  console.log(
    `Estilo aprovado em ${probes.length} declarações de botões, dois temas e duas larguras. Evidências: ${output}`
  );
} finally {
  await browser.close();
}
