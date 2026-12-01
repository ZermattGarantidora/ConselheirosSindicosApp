import type { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";
import {
  createPostgresHostedDocumentAuthorization,
  assertHostedDocumentWorkerDatabase
} from "../../apps/api/security/postgres-hosted-document-authorization.js";
import {
  documentTestConfiguration,
  documentTestJob,
  documentTestNow,
  documentTestRequest,
  documentTestSource
} from "../fixtures/hosted-document-policy.js";

function database() {
  const change = {
    job: true,
    membership: true,
    allowed: true,
    roles: true,
    schema: true,
    policyShape: true,
    failQuery: false,
    failRollback: false
  };
  const query = vi.fn(async (sql: string, values?: unknown[]) => {
    if (sql === "ROLLBACK" && change.failRollback) throw Error("PRIVATE_ROLLBACK");
    if (change.failQuery && sql !== "ROLLBACK") throw Error("PRIVATE_NATIVE");
    if (sql.includes("FROM app.document_versions dv"))
      return {
        rows: change.job
          ? [
              {
                user_id: documentTestSource.userId,
                content_sha256: documentTestSource.contentSha256,
                media_type: documentTestSource.mediaType,
                size_bytes: String(documentTestSource.sizeBytes)
              }
            ]
          : []
      };
    if (sql.includes("FROM app.memberships m"))
      return {
        rows: change.membership
          ? [{ revision: documentTestSource.membershipRevision, allowed: change.allowed }]
          : []
      };
    if (sql.includes("FROM pg_roles r WHERE r.rolname=session_user"))
      return { rows: [{ ready: change.roles }] };
    if (sql.includes("pg_get_constraintdef")) return { rows: [{ ready: change.schema }] };
    if (sql.startsWith("SELECT app.persistent_execution_is_current"))
      return { rows: change.policyShape ? [{ allowed: change.allowed }] : [] };
    void values;
    return { rows: [] };
  });
  const release = vi.fn();
  const pool = { connect: vi.fn(async () => ({ query, release })) } as unknown as Pick<
    Pool,
    "connect"
  >;
  return { change, pool, query, release };
}
describe("Spec 081 — autorização PostgreSQL por tentativa atual", () => {
  it("AC-8102/8105: falha de conexão fica fechada e não expõe detalhes nativos", async () => {
    const pool = {
      connect: vi.fn(async () => {
        throw Error("PRIVATE_CONNECTION");
      })
    } as unknown as Pick<Pool, "connect">;
    const configuration = documentTestConfiguration();
    const authorization = createPostgresHostedDocumentAuthorization(
      pool,
      configuration,
      documentTestJob,
      () => documentTestNow
    );
    await expect(authorization.resolveScope(documentTestRequest)).rejects.toMatchObject({
      code: "transfer_denied"
    });
    expect(await authorization.authorize(documentTestRequest)).toEqual({ allowed: false });
    await expect(assertHostedDocumentWorkerDatabase(pool, configuration)).rejects.toThrow(
      "O banco não atende aos controles documentais hospedados."
    );
  });
  it("AC-8102: deriva uploader e membership privados sob os dois papéis e revalida revogação", async () => {
    const db = database();
    const a = createPostgresHostedDocumentAuthorization(
      db.pool,
      documentTestConfiguration(),
      documentTestJob,
      () => documentTestNow
    );
    expect(await a.resolveScope(documentTestRequest)).toMatchObject({
      userId: documentTestSource.userId,
      membershipRevision: documentTestSource.membershipRevision
    });
    expect((await a.authorize(documentTestRequest)).allowed).toBe(true);
    expect(
      db.query.mock.calls.some(
        ([sql, values]) =>
          sql.includes("FROM app.document_versions dv") &&
          JSON.stringify(values) ===
            JSON.stringify([
              documentTestJob.condominiumId,
              documentTestJob.documentVersionId,
              documentTestJob.jobId,
              documentTestJob.attemptCount
            ])
      )
    ).toBe(true);
    expect(db.query.mock.calls.map(([sql]) => sql)).toContain("SET LOCAL ROLE app_worker");
    expect(db.query.mock.calls.map(([sql]) => sql)).toContain("SET LOCAL ROLE app_runtime");
    db.change.membership = false;
    expect((await a.authorize(documentTestRequest)).allowed).toBe(false);
    expect(db.release).toHaveBeenCalledTimes(3);
    expect(db.query.mock.calls.map(([sql]) => sql)).toContain("ROLLBACK");
  });
  it.each(["job", "membership", "allowed"] as const)(
    "AC-8102: %s revogado impede transporte",
    async (field) => {
      const db = database();
      db.change[field] = false;
      const a = createPostgresHostedDocumentAuthorization(
        db.pool,
        documentTestConfiguration(),
        documentTestJob,
        () => documentTestNow
      );
      expect((await a.authorize(documentTestRequest)).allowed).toBe(false);
      await expect(a.resolveScope(documentTestRequest)).rejects.toMatchObject({
        code: "transfer_denied"
      });
    }
  );
  it.each([{ condominiumId: "other" }, { documentVersions: [] }])(
    "AC-8102: pedido fora do job é recusado sem conectar: %j",
    async (change) => {
      const db = database();
      const a = createPostgresHostedDocumentAuthorization(
        db.pool,
        documentTestConfiguration(),
        documentTestJob,
        () => documentTestNow
      );
      expect((await a.authorize({ ...documentTestRequest, ...change })).allowed).toBe(false);
      expect(db.pool.connect).not.toHaveBeenCalled();
    }
  );
  it("AC-8102: falhas SQL e rollback não expõem causa e sempre liberam a conexão", async () => {
    const db = database();
    db.change.failQuery = true;
    db.change.failRollback = true;
    const a = createPostgresHostedDocumentAuthorization(
      db.pool,
      documentTestConfiguration(),
      documentTestJob,
      () => documentTestNow
    );
    await expect(a.resolveScope(documentTestRequest)).rejects.toMatchObject({
      code: "transfer_denied"
    });
    expect(db.release).toHaveBeenCalledOnce();
  });
  it("AC-8105: preflight só lê, permite pausa e não concede papéis", async () => {
    const db = database();
    db.change.allowed = false;
    await expect(
      assertHostedDocumentWorkerDatabase(db.pool, documentTestConfiguration())
    ).resolves.toBeUndefined();
    expect(db.query.mock.calls.map(([sql]) => sql)).toContain("BEGIN READ ONLY");
    expect(db.query.mock.calls.map(([sql]) => sql).join("\n")).not.toMatch(
      /\bGRANT\b|CREATE ROLE|ALTER TABLE/u
    );
    expect(db.release).toHaveBeenCalledOnce();
  });
  it.each(["roles", "schema", "policyShape"] as const)(
    "AC-8105: preflight recusa %s incompatível e libera conexão",
    async (field) => {
      const db = database();
      db.change[field] = false;
      await expect(
        assertHostedDocumentWorkerDatabase(db.pool, documentTestConfiguration())
      ).rejects.toThrow("O banco não atende aos controles documentais hospedados.");
      expect(db.release).toHaveBeenCalledOnce();
    }
  );
  it("AC-8105: preflight trata erro nativo/rollback com mensagem fechada", async () => {
    const db = database();
    db.change.failQuery = true;
    db.change.failRollback = true;
    await expect(
      assertHostedDocumentWorkerDatabase(db.pool, documentTestConfiguration())
    ).rejects.toThrow("O banco não atende aos controles documentais hospedados.");
    expect(db.release).toHaveBeenCalledOnce();
  });
});
