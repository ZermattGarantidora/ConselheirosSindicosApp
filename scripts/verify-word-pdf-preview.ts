import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { syntheticWordPreview } from "../tests/fixtures/word-preview.js";
import { syntheticDocx } from "../tests/fixtures/synthetic-authoring.js";
import { createLibreOfficeWordRenderer } from "../apps/api/documents/libreoffice-word-pdf.js";
import { createWordPdfPreview } from "../apps/api/documents/word-pdf-preview.js";

const source = syntheticWordPreview();
const hash = (content: Buffer) => createHash("sha256").update(content).digest("hex");
const originalHash = hash(source);
const preview = createWordPdfPreview(createLibreOfficeWordRenderer());
const pdf = await preview({
  condominiumId: "synthetic-preview",
  documentVersionId: "synthetic-two-pages",
  content: source
});
assert.equal(hash(source), originalHash);
const loading = getDocument({
  data: new Uint8Array(pdf),
  useSystemFonts: true,
  isEvalSupported: false
});
const document = await loading.promise;
const texts: string[] = [];
try {
  assert.equal(document.numPages, 2, "A prévia precisa conter as duas páginas.");
  for (let page = 1; page <= document.numPages; page++) {
    const current = await document.getPage(page);
    const text = await current.getTextContent();
    texts.push(text.items.map((item) => ("str" in item ? item.str : "")).join(" "));
    if (page === 1) {
      const operators = await current.getOperatorList();
      assert.ok(
        operators.fnArray.some((operation) =>
          [OPS.paintImageXObject, OPS.paintInlineImageXObject].includes(operation)
        ),
        "A imagem do Word precisa estar na prévia."
      );
    }
  }
} finally {
  await loading.destroy();
}
assert.match(texts[0]!, /Primeira página/u);
assert.match(texts[0]!, /manutenção/u);
assert.match(texts[1]!, /Segunda página/u);
assert.match(texts[1]!, /R\$\s*123,45/u);
assert.match(texts[1]!, /Fim do documento fictício/u);
for (const text of texts) {
  assert.match(text, /Rodapé fictício/u);
  assert.match(text, /CONDOMÍNIO FICTÍCIO - TESTE DE VISUALIZAÇÃO/u);
}
const output = resolve(".local/document-preview-verification");
await mkdir(output, { recursive: true });
const legacySource = syntheticDocx();
const legacyPdf = await preview({
  condominiumId: "synthetic-preview",
  documentVersionId: "synthetic-legacy-text",
  content: legacySource
});
const legacyLoading = getDocument({
  data: new Uint8Array(legacyPdf),
  useSystemFonts: true,
  isEvalSupported: false
});
const legacy = await legacyLoading.promise;
try {
  const page = await legacy.getPage(1);
  const text = await page.getTextContent();
  assert.match(text.items.map((item) => ("str" in item ? item.str : "")).join(" "), /Artigo 1/u);
} finally {
  await legacyLoading.destroy();
}
await writeFile(resolve(output, "FICTICIO-textual.docx"), legacySource, { mode: 0o600 });
await writeFile(resolve(output, "FICTICIO-textual.pdf"), legacyPdf, { mode: 0o600 });
await writeFile(resolve(output, "FICTICIO-duas-paginas.docx"), source, { mode: 0o600 });
await writeFile(resolve(output, "FICTICIO-duas-paginas.pdf"), pdf, { mode: 0o600 });
await writeFile(
  resolve(output, "result.json"),
  JSON.stringify(
    {
      syntheticOnly: true,
      pages: texts.length,
      originalUnchanged: true,
      legacyTextWord: true,
      originalSha256: originalHash,
      pdfSha256: hash(pdf),
      pdfBytes: pdf.length
    },
    null,
    2
  )
);
console.log(
  "Prévia sintética: duas páginas, tabela, acentos e rodapés confirmados; original preservado."
);
