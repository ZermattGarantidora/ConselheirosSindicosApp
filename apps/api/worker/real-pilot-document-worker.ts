import type { Pool } from "pg";
import type { PrivateDocumentReader } from "../documents/private-document-storage.js";
import { createScopedPostgresDocumentProcessor } from "../documents/postgres-document-processing-repository.js";
import { createHostedDocumentProcessingAdapters } from "../documents/hosted-document-processing.js";
import {
  createRealPilotDocumentExecutor,
  type RealPilotDocumentSource
} from "../documents/real-pilot-document-executor.js";
import {
  HostedDocumentExecutionError,
  type HostedDocumentTransferRequest
} from "../documents/hosted-document-execution.js";
import { createRealPilotAuthorization } from "../security/real-pilot-authorization.js";
import {
  assertRealPilotConfiguration,
  type RealPilotConfiguration
} from "../security/real-pilot-configuration.js";
import { createPostgresObservedConsumption } from "../security/postgres-observed-consumption.js";
import type { ProcessingJob, ScopedDocumentProcessor } from "./processing-worker.js";

export function createRealPilotDocumentSourceReader(
  pool: Pick<Pool, "connect">,
  job: ProcessingJob
) {
  return async (request: HostedDocumentTransferRequest): Promise<RealPilotDocumentSource> => {
    if (
      request.condominiumId !== job.condominiumId ||
      request.documentVersions.length !== 1 ||
      request.documentVersions[0]?.id !== job.documentVersionId
    )
      throw new HostedDocumentExecutionError("transfer_denied");
    const client = await pool.connect();
    let broken = false;
    try {
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL ROLE app_worker");
      await client.query("SET LOCAL statement_timeout = '5s'");
      await client.query(
        "SELECT set_config('app.condominium_id',$1,true),set_config('app.processing_job_id',$2,true)",
        [job.condominiumId, job.jobId]
      );
      const result = await client.query<{
        user_id: string;
        content_sha256: string;
        media_type: string;
        size_bytes: string | number;
      }>(
        `
        SELECT dv.uploaded_by_user_id AS user_id,dv.content_sha256,dv.media_type,dv.size_bytes
        FROM app.document_versions dv
        JOIN app.documents d ON d.condominium_id=dv.condominium_id AND d.id=dv.document_id
        JOIN app.storage_objects so ON so.condominium_id=dv.condominium_id AND so.id=dv.storage_object_id
        JOIN app.document_original_contents original ON original.condominium_id=dv.condominium_id AND original.storage_object_id=dv.storage_object_id
        JOIN app.document_version_states s ON s.condominium_id=dv.condominium_id AND s.document_version_id=dv.id
        JOIN app.processing_jobs j ON j.condominium_id=dv.condominium_id AND j.document_version_id=dv.id
        WHERE dv.condominium_id=$1 AND dv.id=$2 AND j.id=$3 AND j.attempt_count=$4
          AND d.status='active' AND s.processing_status='processing' AND s.current_processing_job_id=j.id
          AND j.status='processing' AND j.lease_expires_at>clock_timestamp()
          AND dv.content_sha256=so.content_sha256 AND dv.media_type=so.media_type AND dv.size_bytes=so.size_bytes
          AND octet_length(original.content)=dv.size_bytes LIMIT 1`,
        [job.condominiumId, job.documentVersionId, job.jobId, job.attemptCount]
      );
      const row = result.rows[0];
      if (result.rows.length !== 1 || !row) throw new Error();
      await client.query("SET LOCAL ROLE app_runtime");
      await client.query(
        "SELECT set_config('app.user_id',$1,true),set_config('app.condominium_id',$2,true)",
        [row.user_id, job.condominiumId]
      );
      const membership = await client.query<{ revision: string }>(
        `SELECT m.revision FROM app.memberships m
        JOIN app.users u ON u.id=m.user_id JOIN app.condominiums c ON c.id=m.condominium_id
        WHERE m.user_id=$1 AND m.condominium_id=$2 AND m.role_key='manager' AND m.status='active'
          AND u.status='active' AND c.status='active' AND m.valid_from<=clock_timestamp()
          AND (m.valid_until IS NULL OR m.valid_until>clock_timestamp()) LIMIT 1`,
        [row.user_id, job.condominiumId]
      );
      if (
        membership.rows.length !== 1 ||
        !membership.rows[0]?.revision ||
        !Number.isSafeInteger(Number(row.size_bytes))
      )
        throw new Error();
      const value: RealPilotDocumentSource = {
        scope: {
          kind: "tenant",
          userId: row.user_id,
          condominiumId: job.condominiumId,
          membershipRevision: membership.rows[0].revision
        },
        context: {
          kind: "document",
          jobId: job.jobId,
          attemptCount: job.attemptCount,
          documentVersionId: job.documentVersionId,
          contentSha256: row.content_sha256,
          mediaType: row.media_type,
          sizeBytes: Number(row.size_bytes)
        }
      };
      await client.query("COMMIT");
      return value;
    } catch {
      await client.query("ROLLBACK").catch(() => {
        broken = true;
      });
      throw new HostedDocumentExecutionError("transfer_denied");
    } finally {
      client.release(broken ? true : undefined);
    }
  };
}

export function createRealPilotPostgresDocumentProcessor(options: {
  pool: Pick<Pool, "connect">;
  ledgerPool: Pick<Pool, "connect">;
  storage: PrivateDocumentReader;
  configuration: RealPilotConfiguration;
  apiKey: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}): ScopedDocumentProcessor {
  assertRealPilotConfiguration(options.configuration);
  return {
    async process(input) {
      const authorization = createRealPilotAuthorization({ ...options, role: "app_worker" });
      const ports = createPostgresObservedConsumption({
        policy: options.configuration.observed.consumption,
        operationPool: options.pool,
        hostedPool: options.ledgerPool,
        role: "app_worker",
        authorizeHostedCall: async (key) =>
          key.condominiumId === input.condominiumId &&
          key.policyRevision === options.configuration.observed.consumption.revision &&
          key.documentVersionIds?.length === 1 &&
          key.documentVersionIds[0] === input.documentVersionId &&
          (await authorization.current())
      });
      const executor = createRealPilotDocumentExecutor({
        ...options,
        ports,
        resolveSource: createRealPilotDocumentSourceReader(options.pool, input),
        authorize: authorization.authorize
      });
      const documents = createHostedDocumentProcessingAdapters({
        apiKey: options.apiKey,
        executor,
        photoMode: "document",
        standardProcessing: true,
        ocrModel: options.configuration.capabilities.ocr.model,
        maximumOutputTokens: options.configuration.capabilities.ocr.maximumOutputTokens,
        ...(options.fetch ? { fetch: options.fetch } : {})
      });
      await createScopedPostgresDocumentProcessor(
        options.pool,
        options.storage,
        documents.ocrAdapter,
        undefined,
        undefined,
        documents.photoOcrAdapter
      ).process(input);
    }
  };
}
