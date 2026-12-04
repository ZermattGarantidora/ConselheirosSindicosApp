import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { PoolClient } from "pg";
import { describe, expect, it, vi } from "vitest";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import {
  createUserId,
  type AuthorizedCondominiumContext
} from "../../apps/api/identity/authorized-condominium-context.js";
import {
  collectSmallPdfBody,
  createLargeDocumentUploadController,
  stagedLargeDocumentAdmission,
  type LargeOriginalPolicyRepository
} from "../../apps/api/documents/large-document-upload.js";
import { createPostgresLargeOriginalPolicyRepository } from "../../apps/api/documents/postgres-large-original-policy.js";
const context: AuthorizedCondominiumContext = {
  condominiumId: createCondominiumId("22222222-2222-4222-8222-222222222222"),
  userId: createUserId("11111111-1111-4111-8111-111111111111"),
  membershipRevision: "1",
  roleKey: "manager",
  permissions: ["document:read", "document:upload"]
};
const bytes = 26 * 1024 * 1024,
  now = Date.parse("2026-12-03T12:00:00.000Z");
const validPolicy = () => ({
  enabled: true,
  maximumBytes: 160 * 1024 * 1024,
  originals: [
    {
      contentSha256: "a".repeat(64),
      sizeBytes: bytes,
      validUntil: new Date(now + 60_000).toISOString()
    }
  ]
});
const input = () => ({
  expectedBytes: bytes,
  mediaType: "application/pdf",
  requestId: randomUUID(),
  chatId: randomUUID()
});
function controller(policy: LargeOriginalPolicyRepository, overrides = {}) {
  return createLargeDocumentUploadController({
    enabled: true,
    stagingRoot: ".local/policy-only-fixture",
    maximumResidentBytes: 1024 * 1024 * 1024,
    residentBytes: () => 0,
    now: () => now,
    policy,
    ...overrides
  });
}
describe("política privada do ingresso documental", () => {
  it.each([4, 6])("PDF pequeno declarado com5bytes nega EOF real de %s", async (actual) => {
    await expect(
      collectSmallPdfBody(Readable.from([Buffer.alloc(actual)]), undefined, 5)
    ).rejects.toMatchObject({ statusCode: 422 });
  });
  it("default e ausência de recibo compatível não elevam capacidade nem consultam política", async () => {
    const read = vi.fn(async () => validPolicy());
    expect(
      (await createLargeDocumentUploadController().capabilities(context, true)).maximumPdfBytes
    ).toBe(25 * 1024 * 1024);
    expect((await controller({ read }).capabilities(context, false)).maximumPdfBytes).toBe(
      25 * 1024 * 1024
    );
    expect(read).not.toHaveBeenCalled();
    expect(stagedLargeDocumentAdmission({})).toBeUndefined();
  });
  it("configuração positiva exige recursos definidos", () => {
    expect(() => createLargeDocumentUploadController({ enabled: true })).toThrow();
    expect(() =>
      controller({ read: async () => validPolicy() }, { maximumResidentBytes: 1 })
    ).toThrow();
    expect(() => controller({ read: async () => validPolicy() }, { timeoutMs: 120001 })).toThrow();
  });
  it("política desabilitada ou expirada conserva25MiB e nega corpo antes de staging", async () => {
    for (const value of [
      { ...validPolicy(), enabled: false },
      {
        ...validPolicy(),
        originals: [{ ...validPolicy().originals[0]!, validUntil: new Date(now - 1).toISOString() }]
      }
    ]) {
      const c = controller({ read: async () => value });
      expect((await c.capabilities(context, true)).maximumPdfBytes).toBe(25 * 1024 * 1024);
      await expect(
        c.begin(
          context,
          input(),
          async () => context,
          async () => context,
          true
        )
      ).rejects.toHaveProperty("code");
    }
  });
  it("falha ou dados inválidos da política são sanitizados", async () => {
    const failure = controller({
      read: async () => {
        throw new Error("synthetic-private-cause");
      }
    });
    await expect(failure.capabilities(context, true)).rejects.toMatchObject({ statusCode: 503 });
    await expect(failure.capabilities(context, true)).rejects.not.toThrow(
      "synthetic-private-cause"
    );
    const invalid = controller({
      read: async () => ({ ...validPolicy(), maximumBytes: Number.NaN })
    });
    await expect(invalid.capabilities(context, true)).rejects.toMatchObject({ statusCode: 503 });
  });
  it("permissão, nonce, tamanho, memória e mudança de revisão negam admissão", async () => {
    const c = controller({ read: async () => validPolicy() });
    await expect(
      c.begin(
        { ...context, permissions: ["document:read"] },
        input(),
        async () => context,
        async () => context,
        true
      )
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      c.begin(
        context,
        { ...input(), requestId: "invalid" },
        async () => context,
        async () => context,
        true
      )
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      c.begin(
        context,
        { ...input(), expectedBytes: 160 * 1024 * 1024 + 1 },
        async () => context,
        async () => context,
        true
      )
    ).rejects.toMatchObject({ statusCode: 413 });
    await expect(
      c.begin(
        context,
        input(),
        async () => ({ ...context, membershipRevision: "2" }),
        async () => context,
        true
      )
    ).rejects.toMatchObject({ statusCode: 403 });
    const low = controller(
      { read: async () => validPolicy() },
      { residentBytes: () => Number.NaN }
    );
    await expect(
      low.begin(
        context,
        input(),
        async () => context,
        async () => context,
        true
      )
    ).rejects.toMatchObject({ statusCode: 503 });
  });
  it("slot e cancelamento são privados, idempotentes e sem fila", async () => {
    const c = controller({ read: async () => validPolicy() });
    const first = await c.begin(
      context,
      input(),
      async () => context,
      async () => context,
      true
    );
    try {
      await expect(
        c.begin(
          context,
          input(),
          async () => context,
          async () => context,
          true
        )
      ).rejects.toMatchObject({ code: "large_upload_busy" });
      first.abort();
      await expect(first.materialize()).rejects.toMatchObject({ code: "large_upload_timeout" });
    } finally {
      await first.finish();
      await first.finish();
    }
    const next = await c.begin(
      context,
      input(),
      async () => context,
      async () => context,
      true
    );
    await next.finish();
  });
});

describe("leitor PostgreSQL de política — protocolo SQL mockado, sem conexão", () => {
  function pgFixture(options: { alias?: boolean; fail?: boolean } = {}) {
    const queries: { sql: string; values: unknown }[] = [];
    const release = vi.fn();
    const client = {
      release,
      async query(sql: string, values?: unknown[]) {
        queries.push({ sql, values });
        if (sql.includes("resolve_user_id"))
          return { rows: [{ user_id: options.alias ? context.userId : null }] };
        if (sql.includes("SELECT policy.enabled")) {
          if (options.fail) throw new Error("synthetic-only");
          return {
            rows: [
              {
                enabled: true,
                maximum_bytes: "167772160",
                content_sha256: "a".repeat(64),
                size_bytes: String(bytes),
                valid_until: new Date(now + 60_000)
              }
            ]
          };
        }
        return { rows: [] };
      }
    };
    return {
      queries,
      release,
      repository: createPostgresLargeOriginalPolicyRepository({
        connect: async () => client as unknown as PoolClient
      })
    };
  }
  it("usa apenas SELECT, runtime e parâmetros de ator/tenant; nunca aprova arquivo", async () => {
    const f = pgFixture();
    const value = await f.repository.read(context);
    expect(value.enabled).toBe(true);
    expect(value.originals[0]?.sizeBytes).toBe(bytes);
    expect(f.queries.map((item) => item.sql)).toContain("SET LOCAL ROLE app_runtime");
    expect(f.queries.some((item) => /\b(?:INSERT|UPDATE|DELETE|TRUNCATE)\b/u.test(item.sql))).toBe(
      false
    );
    expect(f.queries.find((item) => item.sql.includes("app.user_id"))?.values).toEqual([
      context.userId
    ]);
    expect(f.queries.find((item) => item.sql.includes("app.condominium_id"))?.values).toEqual([
      context.condominiumId
    ]);
    expect(f.queries.at(-1)?.sql).toBe("COMMIT");
    expect(f.release).toHaveBeenCalledOnce();
  });
  it("resolve alias e falha fecha transação sem expor resultado", async () => {
    const alias = pgFixture({ alias: true });
    expect(
      (await alias.repository.read({ ...context, userId: createUserId("synthetic-alias") }))
        .originals
    ).toHaveLength(1);
    const unknown = pgFixture();
    await expect(
      unknown.repository.read({ ...context, userId: createUserId("unknown") })
    ).rejects.toThrow();
    expect(unknown.queries.at(-1)?.sql).toBe("ROLLBACK");
    const failed = pgFixture({ fail: true });
    await expect(failed.repository.read(context)).rejects.toThrow();
    expect(failed.queries.at(-1)?.sql).toBe("ROLLBACK");
    expect(failed.release).toHaveBeenCalledOnce();
  });
});
