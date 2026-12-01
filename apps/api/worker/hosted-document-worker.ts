import type { Pool } from "pg";
import { createScopedPostgresDocumentProcessor } from "../documents/postgres-document-processing-repository.js";
import { createHostedDocumentProcessingAdapters } from "../documents/hosted-document-processing.js";
import { createPostgresHostedCallLedger } from "../documents/postgres-hosted-call-ledger.js";
import type { PrivateDocumentReader } from "../documents/private-document-storage.js";
import { createPostgresOperationBudgetStore } from "../security/postgres-operation-budget-store.js";
import { createBudgetedHostedDocumentControls } from "../security/hosted-operation-budget.js";
import { createPostgresHostedDocumentAuthorization } from "../security/postgres-hosted-document-authorization.js";
import {
  hostedPilotDocumentLimits,
  type HostedDocumentConfiguration
} from "../security/hosted-document-policy.js";
import type { ScopedDocumentProcessor } from "./processing-worker.js";

/** Bind the claimed job, including its attempt/lease, to every authorization revalidation. */
export function createHostedPostgresDocumentProcessor(
  options: Readonly<{
    pool: Pick<Pool, "connect">;
    ledgerPool: Pick<Pool, "connect">;
    storage: PrivateDocumentReader;
    configuration: HostedDocumentConfiguration;
    apiKey: string;
    fetch?: typeof globalThis.fetch;
    now?: () => number;
  }>
): ScopedDocumentProcessor {
  const ledger = createPostgresHostedCallLedger(options.ledgerPool);
  const store = createPostgresOperationBudgetStore(options.pool, "app_worker");
  const { policy } = options.configuration;
  return {
    async process(input) {
      const authorization = createPostgresHostedDocumentAuthorization(
        options.pool,
        options.configuration,
        input,
        options.now
      );
      const controls = createBudgetedHostedDocumentControls({
        ledger,
        store,
        currency: "BRL",
        operationPolicyRevision: policy.operationPolicyRevision,
        ...authorization,
        budget: () => ({
          currency: "BRL",
          tariffVersion: hostedPilotDocumentLimits.tariffVersion,
          maximumCostMicrounits: hostedPilotDocumentLimits.maximumCostMicrounits,
          tenantDailyLimitMicrounits: 100_000_000,
          globalDailyLimitMicrounits: 100_000_000
        })
      });
      const documents = createHostedDocumentProcessingAdapters({
        apiKey: options.apiKey,
        ocrModel: policy.ocrModel,
        photoMode: "document",
        standardProcessing: true,
        maximumOutputTokens: hostedPilotDocumentLimits.maximumOutputTokens,
        ...controls,
        ...(options.fetch === undefined ? {} : { fetch: options.fetch })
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
