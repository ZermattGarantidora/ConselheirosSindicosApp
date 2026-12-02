import { describe, expect, it, vi } from "vitest";
import { syntheticDocx } from "../fixtures/synthetic-authoring.js";
import { syntheticWordPreview } from "../fixtures/word-preview.js";
import {
  createWordPdfPreview,
  maximumPreviewPdfBytes,
  WordPdfPreviewError
} from "../../apps/api/documents/word-pdf-preview.js";
import { loadWordPdfPreview } from "../../apps/web/DocumentViewer.js";

const source = syntheticDocx();
const pdf = Buffer.from("%PDF-1.7\nFICTICIO\n%%EOF");
const input = { condominiumId: "alameda", documentVersionId: "version-a", content: source };

describe("AC-2012/2013: prévia privada de Word em PDF", () => {
  it("aceita Word completo com imagem incorporada, cabeçalho, rodapé e tabela", async () => {
    const render = vi.fn().mockResolvedValue(pdf);
    expect(
      await createWordPdfPreview(render)({ ...input, content: syntheticWordPreview() })
    ).toEqual(pdf);
    expect(render).toHaveBeenCalledTimes(1);
  });
  it("não confunde declarações de namespaces XML com recursos externos", async () => {
    const render = vi.fn().mockResolvedValue(pdf);
    const content = syntheticDocx(
      '<w:p xmlns:href="https://schemas.invalid/ficticio"><w:r><w:t>FICTICIO.</w:t></w:r></w:p>'
    );
    expect(await createWordPdfPreview(render)({ ...input, content })).toEqual(pdf);
    expect(render).toHaveBeenCalledTimes(1);
  });
  it("conserva o original, limita cache por bytes e usa condomínio, versão e hash", async () => {
    const render = vi.fn().mockResolvedValue(pdf);
    const original = Buffer.from(source);
    const preview = createWordPdfPreview(render, { cacheBytes: pdf.length });
    const first = await preview(input);
    first.fill(0);
    expect(await preview(input)).toEqual(pdf);
    expect(render).toHaveBeenCalledTimes(1);
    await preview({ ...input, condominiumId: "bosque" });
    await preview(input);
    await preview({ ...input, documentVersionId: "version-b" });
    await preview({
      ...input,
      content: syntheticDocx("<w:p><w:r><w:t>Outro texto fictício.</w:t></w:r></w:p>")
    });
    expect(render).toHaveBeenCalledTimes(5);
    expect(source).toEqual(original);
  });
  it("expira cache e não retém saída maior que sua capacidade", async () => {
    let time = 0;
    const render = vi.fn().mockResolvedValue(pdf);
    const preview = createWordPdfPreview(render, { now: () => time, ttlMs: 10 });
    await preview(input);
    time = 10;
    await preview(input);
    expect(render).toHaveBeenCalledTimes(2);
    const uncached = createWordPdfPreview(render, { cacheBytes: 0 });
    await uncached(input);
    await uncached(input);
    expect(render).toHaveBeenCalledTimes(4);
  });
  it("agrupa a mesma conversão e recusa outra até terminar", async () => {
    let finish!: (value: Buffer) => void;
    const render = vi.fn(
      () =>
        new Promise<Buffer>((resolve) => {
          finish = resolve;
        })
    );
    const preview = createWordPdfPreview(render);
    const first = preview(input);
    const second = preview(input);
    await expect(preview({ ...input, condominiumId: "bosque" })).rejects.toMatchObject({
      reason: "busy"
    });
    finish(pdf);
    expect(await first).toEqual(pdf);
    expect(await second).toEqual(pdf);
    expect(render).toHaveBeenCalledTimes(1);
  });
  it("não guarda erros nem PDF inválido e permite nova tentativa", async () => {
    const render = vi
      .fn()
      .mockRejectedValueOnce(new Error("private detail"))
      .mockRejectedValueOnce(new WordPdfPreviewError("timeout"))
      .mockResolvedValueOnce(Buffer.from("not pdf"))
      .mockResolvedValueOnce(
        Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(maximumPreviewPdfBytes)])
      )
      .mockResolvedValue(pdf);
    const preview = createWordPdfPreview(render);
    await expect(preview(input)).rejects.toMatchObject({ reason: "unavailable" });
    await expect(preview(input)).rejects.toMatchObject({ reason: "timeout" });
    await expect(preview(input)).rejects.toMatchObject({ reason: "invalid" });
    await expect(preview(input)).rejects.toMatchObject({ reason: "invalid" });
    expect(await preview(input)).toEqual(pdf);
  });
  it.each([
    Buffer.from("invalid"),
    syntheticDocx(undefined, {
      "word/header1.XML": '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///private">]><x>&a;</x>'
    }),
    syntheticDocx(undefined, { "word/hidden.dat": "<x/>" }),
    syntheticDocx(undefined, {
      "word/media/disguised.png":
        '<svg xmlns="http://www.w3.org/2000/svg"><image href="file:///private"/></svg>'
    }),
    syntheticDocx(
      '<w:p xmlns:q="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:r><w:t>FICTICIO.</w:t><q:instrText>INCLUDETEXT private</q:instrText></w:r></w:p>'
    ),
    syntheticDocx(undefined, { "word/vbaProject.bin": "bad" }),
    syntheticDocx(undefined, { "word/media/active.svg": "<svg/>" }),
    syntheticDocx(undefined, { "word/activeX/active.bin": "bad" }),
    syntheticDocx(
      "<w:p><w:r><w:t>FICTICIO.</w:t></w:r><w:fldSimple w:instr='INCLUDETEXT file:///private'/></w:p>"
    ),
    syntheticDocx(
      "<w:p><w:r><w:t>FICTICIO.</w:t></w:r><w:fldSimple w:instr='HYPERLINK \"https://preview.invalid/outside\"'/></w:p>"
    ),
    syntheticDocx(
      '<w:p><w:r><w:t>FICTICIO.</w:t><w:instrText>HYPER</w:instrText><w:instrText>LINK "https://preview.invalid/outside"</w:instrText></w:r></w:p>'
    ),
    syntheticDocx(
      '<w:p xmlns:v="urn:schemas-microsoft-com:vml"><w:r><w:t>FICTICIO.</w:t></w:r><w:pict><v:shape><v:imagedata src="file:///private"/></v:shape></w:pict></w:p>'
    ),
    syntheticDocx(
      '<w:p xmlns:v="urn:schemas-microsoft-com:vml"><w:r><w:t>FICTICIO.</w:t></w:r><w:pict><v:shape href="https://preview.invalid/outside"/></w:pict></w:p>'
    ),
    syntheticDocx(
      "<w:p><w:r><w:t>FICTICIO.</w:t><w:instrText>INCLUDE</w:instrText><w:instrText>TEXT private</w:instrText></w:r></w:p>"
    ),
    syntheticDocx("<w:p><w:r><w:t>FICTICIO.</w:t></w:r><w:altChunk/></w:p>"),
    syntheticDocx(undefined, {
      "word/_rels/document.xml.rels":
        '<Relationships><Relationship Target="../../private"/></Relationships>'
    }),
    syntheticDocx(undefined, {
      "word/_rels/document.xml.rels":
        '<Relationships><Relationship Target="%66ile:///private"/></Relationships>'
    }),
    syntheticDocx(undefined, {
      "word/_rels/document.xml.rels": '<Relationships><Relationship Target="%xx"/></Relationships>'
    })
  ])("recusa conteúdo inseguro antes do conversor (%#)", async (content) => {
    const render = vi.fn();
    await expect(createWordPdfPreview(render)({ ...input, content })).rejects.toMatchObject({
      reason: "invalid"
    });
    expect(render).not.toHaveBeenCalled();
  });
  it("carrega somente PDF autorizado e conserva o sinal de cancelamento", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response(pdf, { headers: { "content-type": "application/pdf" } }));
    const signal = new AbortController().signal;
    const result = await loadWordPdfPreview(
      fetch,
      { ...input, title: "FICTICIO.docx" },
      { "x-development-user-id": "sindico-demo" },
      signal
    );
    expect(Buffer.from(await result.arrayBuffer())).toEqual(pdf);
    expect(fetch).toHaveBeenCalledWith(
      "/v1/condominiums/alameda/documents/version-a/preview",
      expect.objectContaining({ signal, credentials: "same-origin", cache: "no-store" })
    );
    for (const response of [
      new Response("", { status: 429 }),
      new Response("", { status: 403 }),
      new Response("wrong", { headers: { "content-type": "text/html" } }),
      new Response("", { headers: { "content-type": "application/pdf" } })
    ]) {
      fetch.mockResolvedValueOnce(response);
      await expect(
        loadWordPdfPreview(fetch, { ...input, title: "FICTICIO.docx" }, {}, signal)
      ).rejects.toThrow();
    }
  });
  it("explica falha de conexão antes ou durante a transferência do PDF", async () => {
    const signal = new AbortController().signal;
    const response = new Response(pdf, { headers: { "content-type": "application/pdf" } });
    vi.spyOn(response, "blob").mockRejectedValue(new Error("synthetic transport failure"));
    for (const fetch of [
      vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error("synthetic connection failure")),
      vi.fn<typeof globalThis.fetch>().mockResolvedValue(response)
    ]) {
      await expect(
        loadWordPdfPreview(fetch, { ...input, title: "FICTICIO.docx" }, {}, signal)
      ).rejects.toThrow(
        "Não foi possível carregar a prévia em PDF. Tente novamente ou baixe o Word original."
      );
    }
  });
});
