import { Pool } from "pg";
import {
  assertRealPilotConfiguration,
  type RealPilotConfiguration
} from "../security/real-pilot-configuration.js";
import { assertRealPilotReady } from "../security/real-pilot-authorization.js";
import { createRealPilotPostgresDocumentProcessor } from "./real-pilot-document-worker.js";

import { createPostgresPrivateDocumentStorage } from "../documents/postgres-private-document-storage.js";
import { createHostedDocumentProcessingAdapters } from "../documents/hosted-document-processing.js";
import { createScopedPostgresDocumentProcessor } from "../documents/postgres-document-processing-repository.js";
import {
  processOne,
  type ProcessingJobQueue,
  type ProcessingJobQueueLike,
  type ScopedDocumentProcessor
} from "./processing-worker.js";
import { createPostgresProcessingJobQueue } from "./postgres-processing-job-queue.js";
import { runContinuousDocumentWorker, type WorkerDiagnostic } from "./continuous-worker.js";
import { continuousWorkerConfiguration } from "./worker-configuration.js";
import { persistentExecutionConfiguration } from "../security/persistent-execution.js";
import { hostedDocumentPolicyConfiguration } from "../security/hosted-document-policy.js";
import { persistentDatabaseConfiguration } from "../security/persistent-database.js";
import { assertHostedDocumentWorkerDatabase } from "../security/postgres-hosted-document-authorization.js";
import { createHostedPostgresDocumentProcessor } from "./hosted-document-worker.js";

export type WorkerStage =
  | "configuration"
  | "document_policy"
  | "database_configuration"
  | "database_authorization"
  | "processor_setup"
  | "processing_loop";

export async function startContinuousWorkerFromEnvironment(
  signal: AbortSignal,
  environment: NodeJS.ProcessEnv = process.env,
  onDiagnostic?: (diagnostic: WorkerDiagnostic) => void,
  realPilot?: RealPilotConfiguration,
  setStage?: (stage: WorkerStage) => void
): Promise<number> {
  if (realPilot) {
    assertRealPilotConfiguration(realPilot);
    if (
      persistentExecutionConfiguration(environment)?.revision !==
      realPilot.observed.execution.revision
    )
      throw new Error("Configuração real incompatível com o worker.");
  }
  const configuration = continuousWorkerConfiguration(environment);
  setStage?.("document_policy");
  const documentConfiguration = hostedDocumentPolicyConfiguration(
    environment,
    environment.ALVITRA_HOSTED_DOCUMENT_POLICY === undefined
      ? undefined
      : persistentExecutionConfiguration(environment)
  );
  setStage?.("database_configuration");
  const database =
    documentConfiguration === undefined && realPilot === undefined
      ? {
          connectionString: configuration.databaseUrl,
          ...(configuration.ssl === undefined ? {} : { ssl: configuration.ssl })
        }
      : persistentDatabaseConfiguration(
          environment.DOCUMENT_WORKER_DATABASE_URL?.trim() ||
            environment.DATABASE_URL?.trim() ||
            "",
          environment.DOCUMENT_WORKER_SSL_CA?.trim() ||
            environment.DATABASE_SSL_CA?.trim() ||
            undefined
        );
  const pool = new Pool({
    ...database,
    max: 4,
    connectionTimeoutMillis: 5000,
    query_timeout: 30_000,
    application_name: "alvitra-document-worker"
  });
  let ledgerPool: Pool | undefined;
  try {
    if (documentConfiguration !== undefined || realPilot !== undefined) {
      setStage?.("database_authorization");
      ledgerPool = new Pool({
        ...database,
        max: 2,
        connectionTimeoutMillis: 5000,
        query_timeout: 30_000,
        application_name: "alvitra-hosted-ledger"
      });
      if (realPilot) {
        await assertRealPilotReady({ pool, configuration: realPilot, role: "app_worker" });
        const client = await pool.connect();
        try {
          await client.query("BEGIN READ ONLY");
          const result = await client.query<{ ready: boolean }>(`SELECT
            EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname=session_user AND NOT
              (r.rolsuper OR r.rolinherit OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication))
            AND pg_has_role(session_user,'app_runtime','MEMBER') AND pg_has_role(session_user,'app_worker','MEMBER')
            AND pg_has_role(session_user,'app_observed_ai_executor','MEMBER')
            AND NOT EXISTS(SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication) AND pg_has_role(session_user,r.oid,'MEMBER'))
            AND NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname='app' AND pg_has_role(session_user,n.nspowner,'MEMBER'))
            AND EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname='app_observed_ai_executor'
              AND NOT (r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
              AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid))
            AND NOT pg_has_role('app_runtime','app_observed_ai_executor','MEMBER')
            AND NOT pg_has_role('app_worker','app_observed_ai_executor','MEMBER') AS ready`);
          if (result.rows.length !== 1 || result.rows[0]?.ready !== true)
            throw new Error("O worker não comprovou os papéis reais delimitados.");
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      } else await assertHostedDocumentWorkerDatabase(ledgerPool, documentConfiguration!);
    }
    setStage?.("processor_setup");
    const storage = createPostgresPrivateDocumentStorage(pool);
    // Sem manifesto documental, conservar os adaptadores negativos e as flags antigas inertes.
    const documents = createHostedDocumentProcessingAdapters();
    const processor =
      realPilot !== undefined && ledgerPool !== undefined
        ? createRealPilotPostgresDocumentProcessor({
            pool,
            ledgerPool,
            storage,
            configuration: realPilot,
            apiKey: environment.OPENAI_API_KEY!
          })
        : documentConfiguration !== undefined && ledgerPool !== undefined
          ? createHostedPostgresDocumentProcessor({
              pool,
              ledgerPool,
              storage,
              configuration: documentConfiguration,
              apiKey: environment.OPENAI_API_KEY!
            })
          : createScopedPostgresDocumentProcessor(
              pool,
              storage,
              documents.ocrAdapter,
              documents.imageAnalysisAdapter
            );
    setStage?.("processing_loop");
    return await runContinuousDocumentWorker(
      createPostgresProcessingJobQueue(pool, { leaseSeconds: configuration.leaseSeconds }),
      processor,
      {
        signal,
        pollIntervalMs: configuration.pollIntervalMs,
        heartbeatIntervalMs: configuration.heartbeatIntervalMs,
        ...(onDiagnostic === undefined ? {} : { onDiagnostic })
      }
    );
  } finally {
    await Promise.all([pool.end(), ...(ledgerPool === undefined ? [] : [ledgerPool.end()])]);
  }
}

const emptyQueue: ProcessingJobQueue = {
  async claimNext() {
    return undefined;
  },
  async fail() {}
};

const noOpProcessor: ScopedDocumentProcessor = {
  async process() {}
};

export async function startWorker(
  queue: ProcessingJobQueueLike = emptyQueue,
  processor: ScopedDocumentProcessor = noOpProcessor
): Promise<"processed" | "idle"> {
  return processOne(queue, processor);
}

export async function startPersistentWorker(
  databaseUrl: string,
  environment: NodeJS.ProcessEnv = process.env
): Promise<"processed" | "idle"> {
  if (environment.ALVITRA_HOSTED_DOCUMENT_POLICY !== undefined)
    throw new Error("A leitura documental hospedada exige o worker contínuo separado.");
  // Preserva o contrato legado sem autorizar transferência por flag/chave.
  void environment;
  const pool = new Pool({ connectionString: databaseUrl });
  const storage = createPostgresPrivateDocumentStorage(pool);

  try {
    const documents = createHostedDocumentProcessingAdapters();
    return await processOne(
      createPostgresProcessingJobQueue(pool),
      createScopedPostgresDocumentProcessor(
        pool,
        storage,
        documents.ocrAdapter,
        documents.imageAnalysisAdapter
      )
    );
  } finally {
    await pool.end();
  }
}

export async function startPersistentWorkerFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env
): Promise<"processed" | "idle"> {
  const databaseUrl = environment.DATABASE_URL?.trim();

  if (databaseUrl === undefined || databaseUrl.length === 0) {
    throw new Error("Defina DATABASE_URL para iniciar o worker persistido.");
  }

  return startPersistentWorker(databaseUrl, environment);
}
