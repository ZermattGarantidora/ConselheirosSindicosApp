import { Pool } from "pg";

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

export async function startContinuousWorkerFromEnvironment(
  signal: AbortSignal,
  environment: NodeJS.ProcessEnv = process.env,
  onDiagnostic?: (diagnostic: WorkerDiagnostic) => void
): Promise<number> {
  const configuration = continuousWorkerConfiguration(environment);
  const documentConfiguration = hostedDocumentPolicyConfiguration(
    environment,
    environment.ALVITRA_HOSTED_DOCUMENT_POLICY === undefined
      ? undefined
      : persistentExecutionConfiguration(environment)
  );
  const database =
    documentConfiguration === undefined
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
    if (documentConfiguration !== undefined) {
      ledgerPool = new Pool({
        ...database,
        max: 2,
        connectionTimeoutMillis: 5000,
        query_timeout: 30_000,
        application_name: "alvitra-hosted-ledger"
      });
      await assertHostedDocumentWorkerDatabase(ledgerPool, documentConfiguration);
    }
    const storage = createPostgresPrivateDocumentStorage(pool);
    // Sem manifesto documental, conservar os adaptadores negativos e as flags antigas inertes.
    const documents = createHostedDocumentProcessingAdapters();
    const processor =
      documentConfiguration !== undefined && ledgerPool !== undefined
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
