import { describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createLocalAccessCodeService } from "../../apps/api/identity/local-access-code-store.js";
import type { AccessCodeService } from "../../apps/api/identity/access-code.js";
import type { AccountAuthService } from "../../apps/api/identity/account-auth.js";
import { createUserId } from "../../apps/api/identity/authorized-condominium-context.js";
import { createApi } from "../../apps/api/app/create-api.js";
import { createDevelopmentIdentityRepository } from "../../apps/api/identity/development-identity-repository.js";
import { docxMediaType } from "../../apps/api/documents/extract-docx-text.js";
import {
  createWordPdfPreview,
  WordPdfPreviewError
} from "../../apps/api/documents/word-pdf-preview.js";
import type { RegisteredDocument } from "../../apps/api/documents/document-catalog.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import { syntheticDocx } from "../fixtures/synthetic-authoring.js";
import { createSyntheticTextPdf } from "../fixtures/synthetic-pdfs.js";

const original = syntheticDocx();
const pdf = createSyntheticTextPdf();
const headers = { "x-development-user-id": "sindico-demo" };
function setup(
  options: {
    accessCodeAuth?: AccessCodeService;
    accountAuth?: AccountAuthService;
    onRender?: () => Promise<void>;
    onRead?: () => Promise<void>;
    fail?: WordPdfPreviewError;
    revokeDuring?: boolean;
    removeDuring?: boolean;
    revokeReadDuring?: boolean;
    removeReadDuring?: boolean;
    replaceReadDuring?: boolean;
    mediaType?: "application/pdf" | typeof docxMediaType;
  } = {}
) {
  let revoked = false;
  let removed = false;
  let replaced = false;
  const memberships = createDevelopmentIdentityRepository();
  const document: RegisteredDocument = {
    condominiumId: createCondominiumId("alameda"),
    documentId: "document-a",
    documentVersionId: "version-a",
    title: "FICTICIO.docx",
    documentType: "convention",
    versionNumber: 1,
    sizeBytes: original.length,
    mediaType: options.mediaType ?? docxMediaType,
    processingStatus: "ready",
    validityStatus: "confirmed",
    createdAt: "2026-12-02T12:00:00.000Z",
    expectedPageCount: 1,
    processedPageCount: 1,
    searchablePageCount: 1,
    unreadablePageNumbers: [],
    extractionCompleteness: 1,
    extractionMethod: "docx_text",
    ocrQualityScore: null,
    storageObjectId: "object-a"
  };
  const render = vi.fn(async () => {
    await options.onRender?.();
    if (options.revokeDuring) revoked = true;
    if (options.removeDuring) removed = true;
    if (options.fail) throw options.fail;
    return pdf;
  });
  const readOriginal = vi.fn(async () => {
    await options.onRead?.();
    if (options.revokeReadDuring) revoked = true;
    if (options.removeReadDuring) removed = true;
    if (options.replaceReadDuring) replaced = true;
    return options.mediaType === "application/pdf" ? pdf : original;
  });
  const app = createApi({
    ...(options.accessCodeAuth ? { accessCodeAuth: options.accessCodeAuth } : {}),
    ...(options.accountAuth ? { accountAuth: options.accountAuth } : {}),
    membershipRepository: {
      findMembership: async (input) => (revoked ? undefined : memberships.findMembership(input))
    },
    documentCatalogRepository: {
      listAuthorized: async () =>
        removed ? [] : [replaced ? { ...document, storageObjectId: "object-b" } : document]
    },
    documentStorage: { storeOriginal: vi.fn(), removeOriginal: vi.fn(), ...{ readOriginal } },
    wordPdfPreview: createWordPdfPreview(render)
  });
  return {
    app,
    render,
    readOriginal,
    revoke: () => {
      revoked = true;
    }
  };
}
const url = "/v1/condominiums/alameda/documents/version-a/preview";

describe("AC-2007: autorização atual antes de devolver o original", () => {
  const fileUrl = url.replace("/preview", "/file");
  it.each(["application/pdf", docxMediaType] as const)(
    "conserva o original %s sem conversão quando o acesso permanece válido",
    async (mediaType) => {
      const { app, render, readOriginal } = setup({ mediaType });
      try {
        const result = await app.inject({ url: fileUrl, headers });
        expect(result.statusCode).toBe(200);
        expect(result.rawPayload).toEqual(mediaType === "application/pdf" ? pdf : original);
        expect(result.headers["cache-control"]).toContain("private");
        expect(result.headers["cache-control"]).toContain("no-store");
        expect(readOriginal).toHaveBeenCalledTimes(1);
        expect(render).not.toHaveBeenCalled();
      } finally {
        await app.close();
      }
    }
  );
  it.each(["application/pdf", docxMediaType] as const)(
    "revogar associação durante a leitura de %s nega os bytes",
    async (mediaType) => {
      const { app, render } = setup({ mediaType, revokeReadDuring: true });
      try {
        const result = await app.inject({ url: fileUrl, headers });
        expect(result.statusCode).toBe(403);
        expect(result.headers["cache-control"]).toContain("private");
        expect(result.headers["cache-control"]).toContain("no-store");
        expect(result.rawPayload).not.toEqual(mediaType === "application/pdf" ? pdf : original);
        expect(render).not.toHaveBeenCalled();
      } finally {
        await app.close();
      }
    }
  );
  it.each([{ removeReadDuring: true }, { replaceReadDuring: true }])(
    "nega versão removida ou objeto substituído durante a leitura: %s",
    async (options) => {
      const { app } = setup({ mediaType: "application/pdf", ...options });
      try {
        const result = await app.inject({ url: fileUrl, headers });
        expect(result.statusCode).toBe(404);
        expect(result.rawPayload).not.toEqual(pdf);
      } finally {
        await app.close();
      }
    }
  );
  it("revalida sessão de conta revogada durante a leitura do original", async () => {
    let active = true;
    const auth: AccountAuthService = {
      register: vi.fn(),
      login: vi.fn(),
      loginWithGoogle: vi.fn(),
      authenticate: vi.fn(async (token) =>
        active && token === "synthetic-session"
          ? {
              userId: createUserId("sindico-demo"),
              email: "teste@example.invalid",
              displayName: "FICTICIO"
            }
          : undefined
      ),
      logout: vi.fn(async () => {
        active = false;
      })
    };
    const { app } = setup({
      accountAuth: auth,
      mediaType: "application/pdf",
      onRead: () => auth.logout("synthetic-session")
    });
    try {
      const result = await app.inject({
        url: fileUrl,
        headers: { cookie: "conselheiro_session=synthetic-session" }
      });
      expect(result.statusCode).toBe(401);
      expect(result.rawPayload).not.toEqual(pdf);
    } finally {
      await app.close();
    }
  });
  it("revalida sessão por código revogada durante a leitura do original", async () => {
    const directory = await mkdtemp(join(tmpdir(), "alvitra-original-auth-"));
    const auth = await createLocalAccessCodeService(directory);
    const code = await auth.provision("sindico-demo");
    const session = (await auth.login(code))!;
    const { app } = setup({ accessCodeAuth: auth, onRead: () => auth.logout(session.token) });
    try {
      const result = await app.inject({
        url: fileUrl,
        headers: { cookie: `alvitra_device=${session.token}` }
      });
      expect(result.statusCode).toBe(401);
      expect(result.rawPayload).not.toEqual(original);
    } finally {
      await app.close();
      expect(resolve(directory).startsWith(resolve(tmpdir(), "alvitra-original-auth-"))).toBe(true);
      await rm(directory, { recursive: true, force: true });
    }
  });
  it("nega falta de identidade, outro tenant e versão ausente antes de ler o original", async () => {
    const { app, readOriginal } = setup();
    try {
      expect((await app.inject({ url: fileUrl })).statusCode).toBe(401);
      expect(
        (await app.inject({ url: fileUrl, headers: { "x-development-user-id": "outsider" } }))
          .statusCode
      ).toBe(403);
      expect(
        (await app.inject({ url: fileUrl.replace("alameda", "not-authorized"), headers }))
          .statusCode
      ).toBe(403);
      expect(
        (await app.inject({ url: fileUrl.replace("version-a", "missing"), headers })).statusCode
      ).toBe(404);
      expect(readOriginal).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});

describe("AC-2012/2013: abrir documento completo em PDF", () => {
  it.each([false, true])(
    "revalida a sessão de conta após converter (revogada: %s)",
    async (revoke) => {
      let active = true;
      const auth: AccountAuthService = {
        register: vi.fn(),
        login: vi.fn(),
        loginWithGoogle: vi.fn(),
        authenticate: vi.fn(async (token) =>
          active && token === "synthetic-session"
            ? {
                userId: createUserId("sindico-demo"),
                email: "teste@example.invalid",
                displayName: "FICTICIO"
              }
            : undefined
        ),
        logout: vi.fn(async () => {
          active = false;
        })
      };
      const { app, render } = setup({
        accountAuth: auth,
        onRender: async () => {
          if (revoke) await auth.logout("synthetic-session");
        }
      });
      try {
        expect((await app.inject({ url, headers })).statusCode).toBe(401);
        const result = await app.inject({
          url,
          headers: { cookie: "conselheiro_session=synthetic-session" }
        });
        expect(result.statusCode).toBe(revoke ? 401 : 200);
        if (revoke) expect(result.rawPayload).not.toEqual(pdf);
        else expect(result.rawPayload).toEqual(pdf);
        expect(render).toHaveBeenCalledTimes(1);
      } finally {
        await app.close();
      }
    }
  );
  it("nega cookie revogado durante a conversão e ignora cabeçalho forjado", async () => {
    const directory = await mkdtemp(join(tmpdir(), "alvitra-preview-auth-"));
    const auth = await createLocalAccessCodeService(directory);
    const code = await auth.provision("sindico-demo");
    const session = (await auth.login(code))!;
    const { app, render } = setup({
      accessCodeAuth: auth,
      onRender: () => auth.logout(session.token)
    });
    try {
      expect((await app.inject({ url, headers })).statusCode).toBe(401);
      const result = await app.inject({
        url,
        headers: { cookie: `alvitra_device=${session.token}` }
      });
      expect(result.statusCode).toBe(401);
      expect(result.rawPayload).not.toEqual(pdf);
      expect(render).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
  it("entrega a prévia inline e conserva todos os bytes do DOCX original", async () => {
    const { app, render } = setup();
    try {
      const preview = await app.inject({ url, headers });
      expect(preview.statusCode).toBe(200);
      expect(preview.headers["content-type"]).toBe("application/pdf");
      expect(preview.headers["content-disposition"]).toBe("inline");
      expect(preview.headers["cache-control"]).toContain("no-store");
      expect(preview.rawPayload).toEqual(pdf);
      const file = await app.inject({ url: url.replace("/preview", "/file"), headers });
      expect(file.rawPayload).toEqual(original);
      expect(file.headers["content-type"]).toBe(docxMediaType);
      expect((await app.inject({ url, headers })).rawPayload).toEqual(pdf);
      expect(render).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });
  it("PDF recebido abre com todos os bytes, sem executar conversor", async () => {
    const { app, render } = setup({ mediaType: "application/pdf" });
    try {
      expect((await app.inject({ url, headers })).rawPayload).toEqual(pdf);
      expect(render).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
  it("nega sem identidade, outra conta, outro condomínio e versão desconhecida antes de converter", async () => {
    const { app, render, readOriginal } = setup();
    try {
      expect((await app.inject({ url })).statusCode).toBe(401);
      expect(
        (await app.inject({ url, headers: { "x-development-user-id": "outsider" } })).statusCode
      ).toBe(403);
      expect(
        (await app.inject({ url: url.replace("alameda", "not-authorized"), headers })).statusCode
      ).toBe(403);
      expect(
        (await app.inject({ url: url.replace("version-a", "missing"), headers })).statusCode
      ).toBe(404);
      expect(render).not.toHaveBeenCalled();
      expect(readOriginal).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
  it.each([
    { revokeDuring: true, status: 403 },
    { removeDuring: true, status: 404 }
  ])("revalida ao terminar: %s", async (options) => {
    const { app } = setup(options);
    try {
      const result = await app.inject({ url, headers });
      expect(result.statusCode).toBe(options.status);
      expect(result.rawPayload).not.toEqual(pdf);
    } finally {
      await app.close();
    }
  });
  it("cache não dispensa a autorização atual", async () => {
    const { app, revoke, render } = setup();
    try {
      expect((await app.inject({ url, headers })).statusCode).toBe(200);
      revoke();
      expect((await app.inject({ url, headers })).statusCode).toBe(403);
      expect(render).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });
  it.each([
    { reason: "busy", status: 429 },
    { reason: "timeout", status: 504 },
    { reason: "invalid", status: 422 },
    { reason: "unavailable", status: 503 }
  ] as const)("explica erro sem substituir o original: $reason", async ({ reason, status }) => {
    const { app } = setup({ fail: new WordPdfPreviewError(reason) });
    try {
      expect((await app.inject({ url, headers })).statusCode).toBe(status);
      expect(
        (await app.inject({ url: url.replace("/preview", "/file"), headers })).rawPayload
      ).toEqual(original);
    } finally {
      await app.close();
    }
  });
});
