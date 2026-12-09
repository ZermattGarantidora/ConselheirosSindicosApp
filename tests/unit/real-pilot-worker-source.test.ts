import { describe, it, expect, vi } from "vitest";
import type { Pool } from "pg";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import { createRealPilotDocumentSourceReader } from "../../apps/api/worker/real-pilot-document-worker.js";
import {
  hostedDocumentDestination,
  type HostedDocumentTransferRequest
} from "../../apps/api/documents/hosted-document-execution.js";
function fixture() {
  let source = true,
    member = true,
    fail = "";
  const job = {
    condominiumId: createCondominiumId("22222222-2222-4222-8222-222222222222"),
    jobId: "44444444-4444-4444-8444-444444444444",
    documentVersionId: "55555555-5555-4555-8555-555555555555",
    attemptCount: 2
  };
  const request: HostedDocumentTransferRequest = {
    purpose: "pdf_ocr",
    destination: hostedDocumentDestination,
    model: "gpt-5.6-luna",
    condominiumId: job.condominiumId,
    documentVersions: [
      { id: job.documentVersionId, contentKind: "original", contentSha256: "a".repeat(64) }
    ],
    payloadSha256: "b".repeat(64),
    inputBytes: 100,
    pageCount: 1,
    maximumOutputTokens: 4000
  };
  const client = {
    query: vi.fn(async (sql: string, _values?: unknown[]) => {
      void _values;
      if (fail && sql.includes(fail)) throw Error("PRIVATE");
      return {
        rows: sql.includes("SELECT dv.uploaded_by_user_id")
          ? source
            ? [
                {
                  user_id: "11111111-1111-4111-8111-111111111111",
                  content_sha256: "a".repeat(64),
                  media_type: "application/pdf",
                  size_bytes: "100"
                }
              ]
            : []
          : sql.includes("SELECT m.revision")
            ? member
              ? [{ revision: "synthetic-member" }]
              : []
            : []
      };
    }),
    release: vi.fn()
  };
  const pool = { connect: vi.fn(async () => client) } as unknown as Pick<Pool, "connect">;
  return {
    job,
    request,
    client,
    pool,
    reader: createRealPilotDocumentSourceReader(pool, job),
    removeSource: () => {
      source = false;
    },
    revokeMember: () => {
      member = false;
    },
    failAt: (v: string) => {
      fail = v;
    }
  };
}
describe("Spec 088 — origem documental dinâmica", () => {
  it("AC-8804: resolve uploader real do job, metadata e membership com transação de leitura", async () => {
    const h = fixture();
    expect(await h.reader(h.request)).toMatchObject({
      scope: {
        userId: "11111111-1111-4111-8111-111111111111",
        membershipRevision: "synthetic-member"
      },
      context: { jobId: h.job.jobId, attemptCount: 2, sizeBytes: 100 }
    });
    const queries = h.client.query.mock.calls;
    expect(queries[0]?.[0]).toBe("BEGIN READ ONLY");
    expect(queries.find(([s]) => s.includes("SELECT dv.uploaded_by_user_id"))?.[1]).toEqual([
      h.job.condominiumId,
      h.job.documentVersionId,
      h.job.jobId,
      2
    ]);
    expect(queries.at(-1)?.[0]).toBe("COMMIT");
  });
  it.each(["tenant", "version", "source", "membership", "database"])(
    "AC-8804: %s nega com erro genérico",
    async (kind) => {
      const h = fixture();
      let request = h.request;
      if (kind === "tenant") request = { ...request, condominiumId: "other" };
      if (kind === "version") request = { ...request, documentVersions: [] };
      if (kind === "source") h.removeSource();
      if (kind === "membership") h.revokeMember();
      if (kind === "database") h.failAt("SELECT dv.uploaded_by_user_id");
      await expect(h.reader(request)).rejects.toMatchObject({ code: "transfer_denied" });
      if (["tenant", "version"].includes(kind)) expect(h.pool.connect).not.toHaveBeenCalled();
      else expect(h.client.release).toHaveBeenCalled();
    }
  );
});
