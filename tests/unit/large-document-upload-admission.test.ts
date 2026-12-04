import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import {
  createUserId,
  type AuthorizedCondominiumContext
} from "../../apps/api/identity/authorized-condominium-context.js";
import {
  collectSmallPdfBody,
  createLargeDocumentUploadController,
  stagedLargeDocumentAdmission
} from "../../apps/api/documents/large-document-upload.js";
import {
  InvalidDocumentUploadError,
  uploadDocument
} from "../../apps/api/documents/upload-document.js";

const context: AuthorizedCondominiumContext = {
  condominiumId: createCondominiumId("22222222-2222-4222-8222-222222222222"),
  userId: createUserId("11111111-1111-4111-8111-111111111111"),
  membershipRevision: "1",
  roleKey: "manager",
  permissions: ["document:read", "document:upload"]
};
const content = Buffer.alloc(25 * 1024 * 1024 + 5, 32);
content.write("%PDF-");
const sha = createHash("sha256").update(content).digest("hex");
const root = resolve(".local/large-admission-units");
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
function stream(bytes = content) {
  return Readable.from(
    (function* () {
      for (let offset = 0; offset < bytes.length; offset += 65536)
        yield bytes.subarray(offset, offset + 65536);
    })()
  );
}
async function fixture() {
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(join(root, "synthetic-"));
  cleanups.push(async () => {
    if (dirname(directory) !== root) throw new Error("Raiz inválida.");
    await rm(directory, { recursive: true, force: true });
  });
  let permitted = true;
  const c = createLargeDocumentUploadController({
    enabled: true,
    stagingRoot: directory,
    maximumResidentBytes: 1024 * 1024 * 1024,
    residentBytes: () => 0,
    policy: {
      read: async () => ({
        enabled: true,
        maximumBytes: 160 * 1024 * 1024,
        originals: [
          {
            contentSha256: sha,
            sizeBytes: content.length,
            validUntil: new Date(Date.now() + 60000).toISOString()
          }
        ]
      })
    }
  });
  const admission = await c.begin(
    context,
    {
      expectedBytes: content.length,
      mediaType: "application/pdf",
      requestId: randomUUID(),
      chatId: randomUUID()
    },
    async () => context,
    async () => (permitted ? context : { ...context, membershipRevision: "revoked" }),
    true
  );
  cleanups.push(() => admission.finish());
  return {
    admission,
    directory,
    revoke() {
      permitted = false;
    }
  };
}
describe("admissão privada - integridade e compensação do domínio", () => {
  it("corpo opaco pertence à admissão; materializa bytes verificados e não aceita contexto trocado", async () => {
    const f = await fixture();
    await expect(f.admission.materialize()).rejects.toMatchObject({ statusCode: 400 });
    const body = await f.admission.stage(stream());
    expect(stagedLargeDocumentAdmission(body)).toBe(f.admission);
    expect(stagedLargeDocumentAdmission({ ...body })).toBeUndefined();
    const actual = await f.admission.materialize();
    expect(createHash("sha256").update(actual).digest("hex")).toBe(sha);
    await expect(
      f.admission.assert({ ...context, userId: createUserId("other") }, sha, actual.length)
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(f.admission.assert(context, "b".repeat(64), actual.length)).rejects.toMatchObject({
      statusCode: 422
    });
    await expect(f.admission.stage(stream())).rejects.toMatchObject({ statusCode: 400 });
    f.revoke();
    await expect(f.admission.materialize()).rejects.toMatchObject({ statusCode: 403 });
    await f.admission.finish();
    expect(await readdir(f.directory)).toEqual([]);
  });
  it.each(["signature", "hash", "eof", "excess"])(
    "rejeita %s real e limpa somente o próprio staging",
    async (kind) => {
      const f = await fixture();
      const bytes =
        kind === "eof"
          ? Buffer.from("%PDF-")
          : kind === "excess"
            ? Buffer.concat([content, Buffer.from("x")])
            : Buffer.from(content);
      if (kind === "signature") bytes[0] = 120;
      if (kind === "hash") bytes[bytes.length - 1] = 120;
      await expect(f.admission.stage(stream(bytes))).rejects.toMatchObject({ statusCode: 422 });
      await f.admission.finish();
      expect(await readdir(f.directory)).toEqual([]);
    }
  );
  it("staging abandonado é quarentena e não autoriza apagar arquivo estranho", async () => {
    const f = await fixture();
    await writeFile(join(f.directory, "orphan"), "synthetic");
    await expect(f.admission.stage(stream())).rejects.toMatchObject({ statusCode: 503 });
    await f.admission.finish();
    expect(await readdir(f.directory)).toEqual(["orphan"]);
  });
  it("cancelamento anterior ao corpo impede referência e libera admissão", async () => {
    const f = await fixture();
    f.admission.abort();
    await expect(f.admission.stage(stream())).rejects.toMatchObject({ statusCode: 408 });
    await f.admission.finish();
    expect(await readdir(f.directory)).toEqual([]);
  });
  it("coleção pequena respeita default, limite real e cancelamento", async () => {
    await expect(collectSmallPdfBody(Readable.from([Buffer.from("%PDF-")]))).resolves.toEqual(
      Buffer.from("%PDF-")
    );
    await expect(collectSmallPdfBody(stream())).rejects.toMatchObject({ statusCode: 413 });
    const abort = new AbortController();
    abort.abort();
    await expect(
      collectSmallPdfBody(Readable.from([Buffer.from("%PDF-")]), abort.signal)
    ).rejects.toThrow();
  });
  it.each(["revoked_after_store", "changed_before_store", "changed_after_store", "maximum"])(
    "domínio grande nega %s sem metadados e compensa original quando necessário",
    async (kind) => {
      const bytes = Buffer.from(content);
      const recordUploaded = vi.fn(async () => {}),
        removeOriginal = vi.fn(async () => {});
      const storeOriginal = vi.fn(async () => {
        if (kind === "changed_after_store") bytes[bytes.length - 1] = 120;
        return { storageKey: "opaque-synthetic" };
      });
      let checks = 0;
      const assert = async () => {
        checks++;
        if (kind === "changed_before_store") bytes[bytes.length - 1] = 120;
        if (kind === "revoked_after_store" && checks === 2) throw new Error("synthetic-denied");
      };
      await expect(
        uploadDocument(
          { storeOriginal, removeOriginal },
          { recordUploaded },
          context,
          { title: "Original fictício", documentType: "other", content: bytes },
          { maximumBytes: kind === "maximum" ? 170 * 1024 * 1024 : 160 * 1024 * 1024, assert }
        )
      ).rejects.toThrow();
      expect(recordUploaded).not.toHaveBeenCalled();
      const persisted = kind === "revoked_after_store" || kind === "changed_after_store";
      expect(storeOriginal).toHaveBeenCalledTimes(persisted ? 1 : 0);
      expect(removeOriginal).toHaveBeenCalledTimes(persisted ? 1 : 0);
    }
  );
  it("domínio não aceita grande sem prova do servidor", async () => {
    await expect(
      uploadDocument(
        {
          storeOriginal: async () => ({ storageKey: "synthetic" }),
          removeOriginal: async () => {}
        },
        { recordUploaded: async () => {} },
        context,
        { title: "Grande sem prova", documentType: "other", content }
      )
    ).rejects.toBeInstanceOf(InvalidDocumentUploadError);
  });
});
