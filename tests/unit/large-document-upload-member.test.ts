import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { Pool, PoolClient } from "pg";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import {
  createUserId,
  type AuthorizedCondominiumContext
} from "../../apps/api/identity/authorized-condominium-context.js";
import { createLargeDocumentUploadController } from "../../apps/api/documents/large-document-upload.js";
import {
  createPublishedLargeDocumentUploads,
  largeDocumentUploadConfiguration
} from "../../apps/api/documents/large-document-startup.js";

const mib = 1024 * 1024;
const context: AuthorizedCondominiumContext = {
  userId: createUserId("11111111-1111-4111-8111-111111111111"),
  condominiumId: createCondominiumId("22222222-2222-4222-8222-222222222222"),
  roleKey: "manager",
  membershipRevision: "synthetic-only",
  permissions: ["document:read", "document:upload"]
};
const configuration = {
  DATABASE_URL: "postgresql://synthetic.invalid/fictitious",
  DOCUMENT_LARGE_PDF_ENABLED: "true",
  DOCUMENT_LARGE_PDF_MAX_RESIDENT_BYTES: String(1536 * mib),
  DOCUMENT_LARGE_PDF_STAGING_ROOT: join(tmpdir(), "synthetic-large-member")
};

describe("AC-8624/8625 — upload do membro autorizado", () => {
  it.each([26, 160])(
    "recebe %i MiB em fluxo sem SHA pré-cadastrado",
    async (size) => {
      const root = await mkdtemp(join(tmpdir(), "synthetic-member-"));
      let enabled = true;
      const controller = createLargeDocumentUploadController({
        enabled: true,
        stagingRoot: root,
        maximumResidentBytes: 1536 * mib,
        residentBytes: () => 0,
        policy: {
          read: async () => ({
            enabled,
            maximumBytes: 160 * mib,
            admissionMode: "authorized_member",
            originals: []
          })
        }
      });
      const bytes = size * mib;
      const hash = createHash("sha256");
      const blocks = function* () {
        for (let offset = 0; offset < bytes; offset += mib) {
          const block = Buffer.alloc(mib, 32);
          if (offset === 0) block.write("%PDF-");
          hash.update(block);
          yield block;
        }
      };
      const input = {
        expectedBytes: bytes,
        mediaType: "application/pdf",
        requestId: randomUUID(),
        chatId: randomUUID()
      };
      let admission;
      try {
        expect((await controller.capabilities(context, true)).maximumPdfBytes).toBe(160 * mib);
        await expect(
          controller.begin(
            context,
            { ...input, expectedBytes: 160 * mib + 1 },
            async () => context,
            async () => context,
            true
          )
        ).rejects.toMatchObject({ statusCode: 413 });
        admission = await controller.begin(
          context,
          input,
          async () => context,
          async () => context,
          true
        );
        await admission.stage(Readable.from(blocks()));
        await admission.assert(context, hash.digest("hex"), bytes);
        enabled = false;
        await expect(admission.materialize()).rejects.toMatchObject({ statusCode: 413 });
        expect((await controller.capabilities(context, true)).maximumPdfBytes).toBe(25 * mib);
      } finally {
        await admission?.finish();
        await rm(root, { recursive: true, force: true });
      }
    },
    30000
  );

  it("modo exato sem autorização continua negando antes do corpo", async () => {
    const c = createLargeDocumentUploadController({
      enabled: true,
      stagingRoot: join(tmpdir(), "synthetic-no-write"),
      maximumResidentBytes: 1536 * mib,
      residentBytes: () => 0,
      policy: { read: async () => ({ enabled: true, maximumBytes: 160 * mib, originals: [] }) }
    });
    await expect(
      c.begin(
        context,
        {
          expectedBytes: 26 * mib,
          mediaType: "application/pdf",
          requestId: randomUUID(),
          chatId: randomUUID()
        },
        async () => context,
        async () => context,
        true
      )
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("AC-8626 — configuração e schema do startup", () => {
  it("default negativo e configuração positiva explícita", () => {
    expect(largeDocumentUploadConfiguration({})).toBeUndefined();
    expect(
      largeDocumentUploadConfiguration({ DOCUMENT_LARGE_PDF_ENABLED: "false" })
    ).toBeUndefined();
    expect(largeDocumentUploadConfiguration(configuration)).toEqual({
      stagingRoot: configuration.DOCUMENT_LARGE_PDF_STAGING_ROOT,
      maximumResidentBytes: 1536 * mib
    });
  });
  it.each([
    { DOCUMENT_LARGE_PDF_ENABLED: "yes" },
    { DEMO_MODE: "true" },
    { DATABASE_URL: "" },
    { DOCUMENT_LARGE_PDF_STAGING_ROOT: "relative" },
    { DOCUMENT_LARGE_PDF_MAX_RESIDENT_BYTES: "512" },
    { DOCUMENT_LARGE_PDF_MAX_RESIDENT_BYTES: "NaN" }
  ])("nega configuração incompatível %j", (change) => {
    expect(() => largeDocumentUploadConfiguration({ ...configuration, ...change })).toThrow();
  });
  it.each(["exact_original", "authorized_member", "missing", "failure"])(
    "verifica schema %s sem ativá-lo",
    async (mode) => {
      const query = vi.fn(async (sql: string) => {
        if (sql.startsWith("SELECT")) {
          if (mode === "failure") throw Error("synthetic private cause");
          return { rows: mode === "missing" ? [] : [{ admission_mode: mode }] };
        }
        return { rows: [] };
      });
      const release = vi.fn();
      const pool = { connect: async () => ({ query, release }) as unknown as PoolClient } as Pick<
        Pool,
        "connect"
      >;
      const result = createPublishedLargeDocumentUploads(
        pool,
        largeDocumentUploadConfiguration(configuration)!
      );
      if (["missing", "failure"].includes(mode))
        await expect(result).rejects.toThrow("banco ainda não");
      else expect((await result).enabled).toBe(true);
      expect(query).toHaveBeenCalledWith("BEGIN READ ONLY");
      expect(query).toHaveBeenCalledWith("SET LOCAL ROLE app_runtime");
      expect(release).toHaveBeenCalledOnce();
      expect(query.mock.calls.every(([sql]) => !/INSERT|UPDATE|ALTER/u.test(sql))).toBe(true);
    }
  );
});
