import type { Pool } from "pg";
import type { ProcessingJob } from "../worker/processing-worker.js";
import {
  HostedDocumentExecutionError,
  type HostedDocumentTransferRequest
} from "../documents/hosted-document-execution.js";
import {
  authorizeHostedDocumentSource,
  type HostedDocumentConfiguration,
  type HostedDocumentSource
} from "./hosted-document-policy.js";
import type { BudgetScope } from "./operation-budget.js";

type PoolLike = Pick<Pool, "connect">;
type TenantScope = Extract<BudgetScope, { kind: "tenant" }>;
const denied = () => new HostedDocumentExecutionError("transfer_denied");

/** Each read finishes before ledger/budget locks; nothing authorizes from cached membership. */
export function createPostgresHostedDocumentAuthorization(
  pool: PoolLike,
  configuration: HostedDocumentConfiguration,
  job: ProcessingJob,
  now: () => number = Date.now
) {
  async function source(request: HostedDocumentTransferRequest): Promise<HostedDocumentSource> {
    if (
      request.condominiumId !== job.condominiumId ||
      request.documentVersions.length !== 1 ||
      request.documentVersions[0]?.id !== job.documentVersionId ||
      now() >= Date.parse(configuration.policy.expiresAt)
    )
      throw denied();
    const client = await pool.connect().catch(() => {
      throw denied();
    });
    try {
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL statement_timeout = '5s'");
      await client.query("SET LOCAL ROLE app_worker");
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
        SELECT dv.uploaded_by_user_id AS user_id,dv.content_sha256,so.media_type,so.size_bytes
        FROM app.document_versions dv
        JOIN app.documents d ON d.condominium_id=dv.condominium_id AND d.id=dv.document_id
        JOIN app.storage_objects so ON so.condominium_id=dv.condominium_id AND so.id=dv.storage_object_id
        JOIN app.document_original_contents original ON original.condominium_id=dv.condominium_id AND original.storage_object_id=dv.storage_object_id
        JOIN app.document_version_states s ON s.condominium_id=dv.condominium_id AND s.document_version_id=dv.id
        JOIN app.processing_jobs j ON j.condominium_id=dv.condominium_id AND j.document_version_id=dv.id
        WHERE dv.condominium_id=$1 AND dv.id=$2 AND j.id=$3 AND j.attempt_count=$4
          AND d.status='active' AND s.processing_status='processing' AND s.current_processing_job_id=j.id
          AND j.status='processing' AND j.lease_expires_at>clock_timestamp()
          AND dv.content_sha256=so.content_sha256 AND dv.size_bytes=so.size_bytes AND dv.media_type=so.media_type
          AND octet_length(original.content)=dv.size_bytes
        LIMIT 1`,
        [job.condominiumId, job.documentVersionId, job.jobId, job.attemptCount]
      );
      const row = result.rows[0];
      if (
        result.rows.length !== 1 ||
        !row ||
        !configuration.policy.documents.some(
          (e) =>
            e.condominiumId === job.condominiumId &&
            e.userId === row.user_id &&
            e.contentSha256 === row.content_sha256 &&
            e.mediaType === row.media_type
        )
      )
        throw denied();
      await client.query("SET LOCAL ROLE app_runtime");
      await client.query(
        "SELECT set_config('app.user_id',$1,true),set_config('app.condominium_id',$2,true)",
        [row.user_id, job.condominiumId]
      );
      const membership = await client.query<{ revision: string; allowed: boolean }>(
        `
        SELECT m.revision,app.persistent_execution_is_current($3,'BRL') AS allowed
        FROM app.memberships m
        JOIN app.users u ON u.id=m.user_id
        JOIN app.condominiums c ON c.id=m.condominium_id
        WHERE m.user_id=$1 AND m.condominium_id=$2 AND m.status='active' AND m.role_key='manager'
          AND u.status='active' AND c.status='active'
          AND m.valid_from<=clock_timestamp() AND (m.valid_until IS NULL OR m.valid_until>clock_timestamp())
        LIMIT 1`,
        [row.user_id, job.condominiumId, configuration.policy.operationPolicyRevision]
      );
      const current = membership.rows[0];
      if (
        membership.rows.length !== 1 ||
        current?.allowed !== true ||
        typeof current.revision !== "string" ||
        !current.revision.trim()
      )
        throw denied();
      const value = {
        condominiumId: job.condominiumId,
        documentVersionId: job.documentVersionId,
        userId: row.user_id,
        contentSha256: row.content_sha256,
        mediaType: row.media_type,
        sizeBytes: Number(row.size_bytes),
        membershipRevision: current.revision
      };
      if (!authorizeHostedDocumentSource(configuration, request, value, now).allowed)
        throw denied();
      await client.query("COMMIT");
      return value;
    } catch {
      await client.query("ROLLBACK").catch(() => undefined);
      throw denied();
    } finally {
      client.release();
    }
  }
  return {
    async resolveScope(request: HostedDocumentTransferRequest): Promise<TenantScope> {
      const current = await source(request);
      return {
        kind: "tenant",
        userId: current.userId,
        condominiumId: current.condominiumId,
        membershipRevision: current.membershipRevision
      };
    },
    async authorize(request: HostedDocumentTransferRequest) {
      try {
        return authorizeHostedDocumentSource(configuration, request, await source(request), now);
      } catch {
        return { allowed: false as const };
      }
    }
  };
}

/** No grants, migration or repair: a positive startup only checks the reviewed destination. */
export async function assertHostedDocumentWorkerDatabase(
  pool: PoolLike,
  configuration: HostedDocumentConfiguration
): Promise<void> {
  const client = await pool.connect().catch(() => {
    throw new Error("O banco não atende aos controles documentais hospedados.");
  });
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = '5s'");
    const roles = await client.query<{ ready: boolean }>(`
      SELECT EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname=session_user
          AND NOT (r.rolsuper OR r.rolinherit OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication))
        AND pg_has_role(session_user,'app_worker','MEMBER')
        AND pg_has_role(session_user,'app_runtime','MEMBER')
        AND pg_has_role(session_user,'app_ai_executor','MEMBER')
        AND NOT EXISTS(SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication) AND pg_has_role(session_user,r.oid,'MEMBER'))
        AND NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname='app' AND pg_has_role(session_user,n.nspowner,'MEMBER'))
        AND EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname='app_ai_executor'
          AND NOT (r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
          AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid))
        AND NOT pg_has_role('app_runtime','app_ai_executor','MEMBER')
        AND NOT pg_has_role('app_worker','app_ai_executor','MEMBER') AS ready`);
    if (roles.rows.length !== 1 || roles.rows[0]?.ready !== true) throw denied();
    await client.query("SET LOCAL ROLE app_ai_executor");
    const schema = await client.query<{ ready: boolean }>(`
      SELECT (SELECT count(*)=3 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='app' AND c.relname IN ('hosted_call_control','hosted_call_daily','hosted_call_records') AND c.relrowsecurity AND c.relforcerowsecurity)
        AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid='app.hosted_call_daily'::regclass AND a.attname='currency' AND NOT a.attisdropped)
        AND EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid='app.hosted_call_daily'::regclass AND c.contype='p' AND pg_get_constraintdef(c.oid)='PRIMARY KEY (period, currency)')
        AND has_table_privilege(current_user,'app.hosted_call_records','SELECT')
        AND has_table_privilege(current_user,'app.hosted_call_records','INSERT')
        AND has_table_privilege(current_user,'app.hosted_call_records','UPDATE')
        AND has_table_privilege(current_user,'app.hosted_call_daily','SELECT')
        AND has_table_privilege(current_user,'app.hosted_call_daily','INSERT')
        AND has_table_privilege(current_user,'app.hosted_call_daily','UPDATE')
        AND has_table_privilege(current_user,'app.hosted_call_control','SELECT')
        AND has_table_privilege(current_user,'app.hosted_call_control','UPDATE') AS ready`);
    if (schema.rows.length !== 1 || schema.rows[0]?.ready !== true) throw denied();
    await client.query("SET LOCAL ROLE app_worker");
    const policy = await client.query<{ allowed: boolean }>(
      "SELECT app.persistent_execution_is_current($1,'BRL') AS allowed",
      [configuration.policy.operationPolicyRevision]
    );
    if (policy.rows.length !== 1 || typeof policy.rows[0]?.allowed !== "boolean") throw denied();
    await client.query("COMMIT");
  } catch {
    await client.query("ROLLBACK").catch(() => undefined);
    throw new Error("O banco não atende aos controles documentais hospedados.");
  } finally {
    client.release();
  }
}
