import type { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";
import {
  documentTestConfiguration,
  documentTestJob,
  documentTestRequest
} from "../fixtures/hosted-document-policy.js";
const calls = vi.hoisted(() => ({
  controls: vi.fn(),
  adapters: vi.fn(),
  processor: vi.fn(),
  authorization: vi.fn(),
  ledger: vi.fn(),
  store: vi.fn(),
  process: vi.fn(async () => {})
}));
vi.mock("../../apps/api/documents/postgres-hosted-call-ledger.js", () => ({
  createPostgresHostedCallLedger: calls.ledger
}));
vi.mock("../../apps/api/security/postgres-operation-budget-store.js", () => ({
  createPostgresOperationBudgetStore: calls.store
}));
vi.mock("../../apps/api/security/postgres-hosted-document-authorization.js", () => ({
  createPostgresHostedDocumentAuthorization: calls.authorization
}));
vi.mock("../../apps/api/security/hosted-operation-budget.js", () => ({
  createBudgetedHostedDocumentControls: calls.controls
}));
vi.mock("../../apps/api/documents/hosted-document-processing.js", () => ({
  createHostedDocumentProcessingAdapters: calls.adapters
}));
vi.mock("../../apps/api/documents/postgres-document-processing-repository.js", () => ({
  createScopedPostgresDocumentProcessor: calls.processor
}));
import { createHostedPostgresDocumentProcessor } from "../../apps/api/worker/hosted-document-worker.js";
describe("Spec 081 — composição do worker documental", () => {
  it.each([false, true])(
    "AC-8103/8104: vincula tentativa, orçamento pai e pool próprio; fetch injetado=%s",
    async (customFetch) => {
      vi.clearAllMocks();
      const pool = {} as Pick<Pool, "connect">,
        ledgerPool = {} as Pick<Pool, "connect">;
      const storage = { readOriginal: vi.fn() };
      const ledger = {},
        store = {},
        authorization = { authorize: vi.fn(), resolveScope: vi.fn() };
      const controls = { authorize: authorization.authorize, callControl: {} };
      const ocr = {},
        photo = {};
      calls.ledger.mockReturnValue(ledger);
      calls.store.mockReturnValue(store);
      calls.authorization.mockReturnValue(authorization);
      calls.controls.mockReturnValue(controls);
      calls.adapters.mockReturnValue({ ocrAdapter: ocr, photoOcrAdapter: photo });
      calls.processor.mockReturnValue({ process: calls.process });
      const configuration = documentTestConfiguration(),
        fetch = vi.fn();
      const processor = createHostedPostgresDocumentProcessor({
        pool,
        ledgerPool,
        storage,
        configuration,
        apiKey: "synthetic",
        ...(customFetch ? { fetch } : {})
      });
      await processor.process(documentTestJob);
      expect(calls.ledger).toHaveBeenCalledWith(ledgerPool);
      expect(calls.store).toHaveBeenCalledWith(pool, "app_worker");
      expect(calls.authorization).toHaveBeenCalledWith(
        pool,
        configuration,
        documentTestJob,
        undefined
      );
      const budget = calls.controls.mock.calls[0]![0];
      expect(budget).toMatchObject({
        ledger,
        store,
        currency: "BRL",
        operationPolicyRevision: configuration.policy.operationPolicyRevision,
        ...authorization
      });
      expect(budget.budget(documentTestRequest)).toEqual({
        currency: "BRL",
        tariffVersion: "synthetic-20261130-luna-standard-brl-v1",
        maximumCostMicrounits: 5_000_000,
        tenantDailyLimitMicrounits: 100_000_000,
        globalDailyLimitMicrounits: 100_000_000
      });
      expect(calls.adapters).toHaveBeenCalledWith({
        apiKey: "synthetic",
        ocrModel: "gpt-6-luna",
        photoMode: "document",
        standardProcessing: true,
        maximumOutputTokens: 4000,
        ...controls,
        ...(customFetch ? { fetch } : {})
      });
      expect(calls.processor).toHaveBeenCalledWith(pool, storage, ocr, undefined, undefined, photo);
      expect(calls.process).toHaveBeenCalledWith(documentTestJob);
      const next = { ...documentTestJob, attemptCount: 2 };
      await processor.process(next);
      expect(calls.authorization).toHaveBeenLastCalledWith(pool, configuration, next, undefined);
      expect(fetch).not.toHaveBeenCalled();
    }
  );
});
