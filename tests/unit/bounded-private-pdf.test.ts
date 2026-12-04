import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createBoundedLocalPdfStorage,
  maximumBoundedPdfBytes,
  maximumOriginalBlockBytes
} from "../../apps/api/documents/bounded-private-pdf.js";
import {
  extractPdfTextByPage,
  extractPdfTextByPageFromRanges
} from "../../apps/api/documents/extract-pdf-text.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import {
  createUserId,
  type AuthorizedCondominiumContext
} from "../../apps/api/identity/authorized-condominium-context.js";
import { chunkPage } from "../../apps/api/retrieval/retrieval-contract.js";
import { createSyntheticPdf } from "../fixtures/synthetic-pdfs.js";
import { createDevelopmentDocumentMemory } from "../../apps/api/documents/development-document-memory.js";
import { createDevelopmentDocumentUploadRepository } from "../../apps/api/documents/development-document-upload-repository.js";
import { uploadDocument } from "../../apps/api/documents/upload-document.js";

const context: AuthorizedCondominiumContext = {
  condominiumId: createCondominiumId("synthetic-bounded"),
  userId: createUserId("synthetic-uploader"),
  roleKey: "manager",
  membershipRevision: "1",
  permissions: ["document:upload", "document:read"]
};
const content = createSyntheticPdf(["Primeira pagina", null, "Ultima pagina"]);
const sha = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
async function* blocks(value: Uint8Array, size = 64) {
  for (let offset = 0; offset < value.length; offset += size)
    yield value.subarray(offset, offset + size);
}
const roots: string[] = [];
async function setup(extra: Partial<Parameters<typeof createBoundedLocalPdfStorage>[0]> = {}) {
  const rootDirectory = await mkdtemp(join(tmpdir(), "alvitra-bounded-pdf-"));
  roots.push(rootDirectory);
  return {
    rootDirectory,
    storage: createBoundedLocalPdfStorage({
      rootDirectory,
      enabled: true,
      authorize: async () => true,
      ...extra
    })
  };
}
const input = (overrides = {}) => ({
  expectedBytes: content.length,
  expectedSha256: sha(content),
  blocks: blocks(content),
  ...overrides
});
afterEach(async () => {
  for (const root of roots.splice(0)) {
    if (!resolve(root).startsWith(resolve(tmpdir(), "alvitra-bounded-pdf-")))
      throw new Error("Raiz de teste inválida.");
    await rm(root, { recursive: true, force: true });
  }
});

describe("Spec 086 - admissão privada por blocos", () => {
  it.each([3, 4])(
    "cancelamento no autorizador final não publica a admissão (chamada %i)",
    async (abortAt) => {
      const controller = new AbortController();
      let authorizations = 0;
      const { storage, rootDirectory } = await setup({
        authorize: async () => {
          if (++authorizations === abortAt) controller.abort();
          return true;
        }
      });
      await expect(
        storage.admit(
          context,
          input({ blocks: blocks(content, content.length), signal: controller.signal })
        )
      ).rejects.toMatchObject({ code: "unavailable" });
      expect(controller.signal.aborted).toBe(true);
      for (const tenant of await readdir(rootDirectory))
        expect(await readdir(join(rootDirectory, tenant))).toEqual([]);
    }
  );
  it("OCR pendente não libera chunks, fontes ou análise das páginas textuais", async () => {
    const catalog = createDevelopmentDocumentUploadRepository();
    const memory = createDevelopmentDocumentMemory();
    const record = await uploadDocument(
      {
        storeOriginal: async () => ({ storageKey: "synthetic-only" }),
        removeOriginal: async () => undefined
      },
      catalog,
      context,
      { title: "PDF misto fictício", documentType: "other", content }
    );
    let summary;
    const status = await memory.indexUploaded({
      record,
      content,
      validityConfirmed: true,
      onExtractionSummary: (value) => {
        summary = value;
      }
    });
    expect(status).toBe("needs_review");
    expect(summary).toMatchObject({
      expectedPageCount: 3,
      searchablePageCount: 2,
      unreadablePageNumbers: [2]
    });
    await catalog.updateProcessingStatus!(context, {
      documentVersionId: record.documentVersionId,
      processingStatus: status === "pending_confirmation" ? "ready" : status
    });
    expect((await catalog.listAuthorized(context))[0]?.processingStatus).toBe("needs_review");
    expect(
      await memory.index.findAuthorizedCandidates(context, {
        query: "pagina",
        limit: 100,
        minimumQualityScore: 0,
        asOf: new Date()
      })
    ).toEqual([]);
    expect(await memory.analysisReader.readAuthorized(context, [record.documentVersionId])).toEqual(
      []
    );
    for (const page of [1, 2, 3])
      expect(
        await memory.createSourceReader(catalog).getAuthorizedPage(context, {
          documentId: record.documentId,
          documentVersionId: record.documentVersionId,
          page
        })
      ).toBeUndefined();
  });
  it("revalida revogação depois da leitura antes de devolver bytes", async () => {
    let reads = 0,
      revocationDuringRead = false;
    const { storage } = await setup({
      authorize: async (_context, action) =>
        !revocationDuringRead || action !== "read" || ++reads < 2
    });
    const reference = await storage.admit(context, input());
    const source = await storage.open(context, reference);
    revocationDuringRead = true;
    try {
      await expect(source.readRange(0, 5)).rejects.toMatchObject({ code: "denied" });
    } finally {
      await source.close();
    }
  });
  it("detecta alteração depois de open e confere ranges que cruzam blocos", async () => {
    const { storage, rootDirectory } = await setup();
    const padded = Buffer.alloc(maximumOriginalBlockBytes * 2 + 17, 42);
    padded.write("%PDF-");
    const reference = await storage.admit(context, {
      expectedBytes: padded.length,
      expectedSha256: sha(padded),
      blocks: blocks(padded, 77777)
    });
    const source = await storage.open(context, reference);
    try {
      const begin = maximumOriginalBlockBytes - 7,
        end = maximumOriginalBlockBytes + 9;
      expect(Buffer.from(await source.readRange(begin, end))).toEqual(padded.subarray(begin, end));
      const tenant = (await readdir(rootDirectory))[0]!;
      padded[maximumOriginalBlockBytes + 3] = 11;
      await writeFile(join(rootDirectory, tenant, reference.objectId, "original.pdf"), padded);
      await expect(source.readRange(begin, end)).rejects.toMatchObject({ code: "integrity" });
    } finally {
      await source.close();
    }
  });
  it("nega por padrão e nega política desabilitada", async () => {
    const first = await setup();
    const defaultDenied = createBoundedLocalPdfStorage({
      rootDirectory: first.rootDirectory,
      enabled: true
    });
    await expect(defaultDenied.admit(context, input())).rejects.toMatchObject({ code: "denied" });
    const second = await setup({ enabled: false });
    await expect(second.storage.admit(context, input())).rejects.toMatchObject({ code: "denied" });
    expect(await readdir(second.rootDirectory)).toEqual([]);
  });
  it("nega advisor e sanitiza falha do autorizador", async () => {
    const { storage } = await setup();
    await expect(
      storage.admit({ ...context, permissions: ["document:read"] }, input())
    ).rejects.toMatchObject({ code: "denied" });
    const failed = await setup({
      authorize: async () => {
        throw new Error("privado");
      }
    });
    await expect(failed.storage.admit(context, input())).rejects.toThrow("O original privado");
  });
  it.each([
    { expectedBytes: maximumBoundedPdfBytes + 1 },
    { expectedBytes: 4 },
    { expectedBytes: 1.5 },
    { expectedSha256: "x" }
  ])("recusa metadados inválidos antes de criar objetos: %j", async (override) => {
    const { storage, rootDirectory } = await setup();
    await expect(storage.admit(context, input(override))).rejects.toMatchObject({
      code: "invalid"
    });
    expect(await readdir(rootDirectory)).toEqual([]);
  });
  it("preserva original e rejeita total/hash/assinatura/bloco inválidos", async () => {
    const { storage } = await setup();
    const reference = await storage.admit(context, input());
    for (const changed of [
      input({ expectedSha256: "0".repeat(64) }),
      input({ expectedBytes: content.length + 1 }),
      input({ expectedBytes: content.length - 1 }),
      input({ blocks: blocks(Buffer.alloc(content.length)) }),
      input({
        blocks: blocks(Buffer.alloc(maximumOriginalBlockBytes + 1), maximumOriginalBlockBytes + 1)
      })
    ]) {
      await expect(storage.admit(context, changed)).rejects.toHaveProperty("code");
    }
    const source = await storage.open(context, reference);
    try {
      expect(Buffer.from(await source.readRange(0, content.length))).toEqual(content);
    } finally {
      await source.close();
    }
  });
  it("revogação durante envio remove o objeto incompleto e permite nova admissão", async () => {
    let allowed = true;
    const { storage, rootDirectory } = await setup({ authorize: async () => allowed });
    async function* interrupted() {
      yield content.subarray(0, 6);
      allowed = false;
      yield content.subarray(6);
    }
    await expect(storage.admit(context, input({ blocks: interrupted() }))).rejects.toMatchObject({
      code: "denied"
    });
    const tenants = await readdir(rootDirectory);
    expect(await readdir(join(rootDirectory, tenants[0]!))).toEqual([]);
    allowed = true;
    await expect(storage.admit(context, input())).resolves.toHaveProperty(
      "contentSha256",
      sha(content)
    );
  });
  it("cancela fluxo e não mantém fila de uploads", async () => {
    const { storage } = await setup();
    let release!: () => void;
    const wait = new Promise<void>((done) => {
      release = done;
    });
    async function* delayed() {
      await wait;
      yield content;
    }
    const first = storage.admit(context, input({ blocks: delayed() }));
    await expect(storage.admit(context, input())).rejects.toMatchObject({ code: "busy" });
    release();
    await first;
    await expect(
      storage.admit(context, input({ signal: AbortSignal.abort() }))
    ).rejects.toMatchObject({ code: "unavailable" });
  });
  it("nega outro tenant, referência alterada, ranges inválidos e acesso revogado", async () => {
    let allowed = true;
    const { storage } = await setup({ authorize: async () => allowed });
    const reference = await storage.admit(context, input());
    await expect(
      storage.open({ ...context, condominiumId: createCondominiumId("foreign") }, reference)
    ).rejects.toMatchObject({ code: "denied" });
    await expect(
      storage.open(context, { ...reference, contentSha256: "0".repeat(64) })
    ).rejects.toMatchObject({ code: "integrity" });
    const source = await storage.open(context, reference);
    for (const [begin, end] of [
      [-1, 4],
      [0, content.length + 1],
      [1, 1],
      [0.5, 3]
    ])
      await expect(source.readRange(begin!, end!)).rejects.toMatchObject({ code: "invalid" });
    allowed = false;
    await expect(source.readRange(0, 5)).rejects.toMatchObject({ code: "denied" });
    await source.close();
    allowed = true;
    await expect(source.readRange(0, 5)).rejects.toMatchObject({ code: "invalid" });
  });
  it("autoriza outro leitor do mesmo condomínio e detecta bytes alterados", async () => {
    const { storage, rootDirectory } = await setup();
    const reference = await storage.admit(context, input());
    const source = await storage.open(
      { ...context, userId: createUserId("other-authorized-reader") },
      reference
    );
    await source.close();
    const tenant = (await readdir(rootDirectory))[0]!;
    await writeFile(
      join(rootDirectory, tenant, reference.objectId, "original.pdf"),
      Buffer.alloc(content.length)
    );
    await expect(storage.open(context, reference)).rejects.toMatchObject({ code: "integrity" });
  });
  it("extração por intervalos mantém páginas, hashes, offsets e chunks do caminho anterior", async () => {
    const { storage } = await setup();
    const reference = await storage.admit(context, input());
    const source = await storage.open(context, reference);
    const read = vi.fn(source.readRange);
    try {
      const actual = await extractPdfTextByPageFromRanges({ ...source, readRange: read });
      const baseline = await extractPdfTextByPage(content);
      expect(actual).toEqual(baseline);
      expect(actual[1]?.qualityScore).toBe(0);
      const chunks = (pages: typeof actual) =>
        pages.flatMap((page) =>
          chunkPage({
            condominiumId: context.condominiumId,
            documentVersionId: "version",
            documentPageId: `page-${page.pageIndex}`,
            pageNumber: page.pageNumber,
            extractedText: page.extractedText
          })
        );
      expect(chunks(actual)).toEqual(chunks(baseline));
      expect(read).toHaveBeenCalled();
      expect(
        read.mock.calls.every(([begin, end]) => end - begin <= maximumOriginalBlockBytes)
      ).toBe(true);
    } finally {
      await source.close();
    }
  });
  it("falha genérica em erro de range sem aguardar indefinidamente", async () => {
    await expect(
      extractPdfTextByPageFromRanges({
        byteLength: content.length,
        contentSha256: sha(content),
        readRange: async () => {
          throw new Error("privado");
        },
        close: async () => undefined
      })
    ).rejects.toThrow("leitura privada");
  });
});
