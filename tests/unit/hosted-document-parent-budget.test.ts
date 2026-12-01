import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHostedDocumentProcessingAdapters } from "../../apps/api/documents/hosted-document-processing.js";
import { createSyntheticFileHostedCallLedger } from "../../apps/api/documents/synthetic-file-hosted-call-ledger.js";
import {
  createBudgetedHostedDocumentControls,
  createHostedOperationBudget
} from "../../apps/api/security/hosted-operation-budget.js";
import { createLocalOperationBudgetStore } from "../../apps/api/security/local-operation-budget-store.js";
import {
  budgetDigest,
  createBudgetedOperationRunner,
  type BudgetRequest
} from "../../apps/api/security/operation-budget.js";
import {
  authorizeHostedDocumentSource,
  hostedPilotDocumentLimits
} from "../../apps/api/security/hosted-document-policy.js";
import {
  documentTestConfiguration,
  documentTestContent,
  documentTestIds,
  documentTestNow,
  documentTestSource
} from "../fixtures/hosted-document-policy.js";
import { syntheticPhotoTranscript } from "../fixtures/synthetic-document-photo.js";
let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "alvitra-document-parent-"));
});
afterEach(async () => {
  if (
    resolve(dirname(directory)) !== resolve(tmpdir()) ||
    !basename(directory).startsWith("alvitra-document-parent-")
  )
    throw Error("Temporário inválido");
  await rm(directory, { recursive: true, force: true });
});
const response = () =>
  Response.json({
    status: "completed",
    output: [
      {
        content: [
          {
            type: "output_text",
            text: JSON.stringify({
              pages: [{ pageIndex: 0, extractedText: syntheticPhotoTranscript, qualityScore: 1 }]
            })
          }
        ]
      }
    ]
  });
const scope = {
  kind: "tenant" as const,
  userId: documentTestIds.userId,
  condominiumId: documentTestIds.condominiumId,
  membershipRevision: documentTestSource.membershipRevision
};
const input = {
  condominiumId: documentTestIds.condominiumId,
  documentVersionId: documentTestIds.versionId,
  content: documentTestContent,
  mediaType: "image/png" as const,
  expectedPageCount: 1
};
function setup(limit = 100_000_000) {
  const configuration = documentTestConfiguration();
  const requests: BudgetRequest[] = [];
  const store = createLocalOperationBudgetStore({
    directory: join(directory, "budget"),
    confirmation: "synthetic-only",
    now: () => new Date(documentTestNow),
    policy: {
      enabled: true,
      revision: configuration.policy.operationPolicyRevision,
      currency: "BRL",
      scopeDailyCost: limit,
      globalDailyCost: limit,
      scopeDailyOperations: 100,
      globalDailyOperations: 100,
      scopeConcurrent: 1,
      globalConcurrent: 2
    }
  });
  let source = { ...documentTestSource };
  const controls = createBudgetedHostedDocumentControls({
    currency: "BRL",
    operationPolicyRevision: configuration.policy.operationPolicyRevision,
    store: {
      async mutate(action, request, details) {
        if (action === "reserve") requests.push(request);
        return store.mutate(action, request, details);
      }
    },
    ledger: createSyntheticFileHostedCallLedger({
      directory: join(directory, "ledger"),
      confirmation: "synthetic-only",
      now: () => documentTestNow
    }),
    resolveScope: async () => scope,
    authorize: async (request) =>
      authorizeHostedDocumentSource(configuration, request, source, () => documentTestNow),
    budget: () => ({
      currency: "BRL",
      tariffVersion: hostedPilotDocumentLimits.tariffVersion,
      maximumCostMicrounits: 5_000_000,
      tenantDailyLimitMicrounits: 100_000_000,
      globalDailyLimitMicrounits: 100_000_000
    })
  });
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response());
  const create = () =>
    createHostedDocumentProcessingAdapters({
      apiKey: "synthetic",
      ocrModel: "gpt-6-luna",
      photoMode: "document",
      standardProcessing: true,
      maximumOutputTokens: 4000,
      ...controls,
      fetch
    });
  return {
    configuration,
    requests,
    store,
    create,
    fetch,
    changeVersion: () => {
      source = { ...source, documentVersionId: "55555555-5555-4555-8555-555555555555" };
      return source.documentVersionId;
    }
  };
}
describe("Spec 081 — revisão operacional compartilhada", () => {
  it("AC-8104: passa exatamente a revisão pai e retoma OCR sem nova reserva", async () => {
    const s = setup();
    const first = await s.create().photoOcrAdapter!.recognize(input);
    expect(first.status).toBe("completed");
    expect(await s.create().photoOcrAdapter!.recognize(input)).toEqual(first);
    expect(s.requests).toHaveLength(1);
    expect(s.requests[0]?.policyRevision).toBe(s.configuration.policy.operationPolicyRevision);
    expect(s.requests[0]?.policyRevision).not.toBe(budgetDigest(s.configuration.revision));
    expect(s.fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(s.fetch.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({
      model: "gpt-6-luna",
      max_output_tokens: 4000,
      store: false,
      service_tier: "default",
      reasoning: { effort: "low" }
    });
    expect(body).not.toHaveProperty("tools");
    expect(String(s.fetch.mock.calls[0]?.[0])).toBe("https://api.openai.com/v1/responses");
  });
  it("AC-8104: conversa e OCR consomem o mesmo teto antes de qualquer segundo envio", async () => {
    const s = setup(10_000_000);
    const runner = createBudgetedOperationRunner({ store: s.store, authorize: async () => true });
    await runner.execute(
      {
        scope,
        operationId: "66666666-6666-4666-8666-666666666666",
        kind: "question",
        payloadHash: budgetDigest("synthetic-conversation"),
        policyRevision: s.configuration.policy.operationPolicyRevision,
        maximumCostMicrounits: 5_000_000
      },
      async () => ({
        value: "synthetic",
        outputHash: budgetDigest("synthetic"),
        actualCostMicrounits: 5_000_000
      })
    );
    expect((await s.create().photoOcrAdapter!.recognize(input)).status).toBe("completed");
    expect(
      (
        await s
          .create()
          .photoOcrAdapter!.recognize({ ...input, documentVersionId: s.changeVersion() })
      ).status
    ).toBe("unavailable");
    expect(s.fetch).toHaveBeenCalledTimes(1);
    const saved = JSON.parse(
      await readFile(join(directory, "budget", "operation-budgets.json"), "utf8")
    );
    expect(saved.receipts).toHaveLength(2);
  });
  it.each(["", "not-a-digest"])(
    "AC-8104: revisão explícita inválida é recusada: %s",
    (operationPolicyRevision) => {
      const s = setup();
      expect(() =>
        createHostedOperationBudget({
          store: s.store,
          resolveScope: async () => scope,
          operationPolicyRevision
        })
      ).toThrow();
      expect(s.fetch).not.toHaveBeenCalled();
    }
  );
  it.each([0, 16_001, 1.5])(
    "AC-8103: saída fora dos limites não cria transporte: %s",
    async (maximumOutputTokens) => {
      const s = setup();
      const adapter = createHostedDocumentProcessingAdapters({
        apiKey: "synthetic",
        maximumOutputTokens,
        syntheticContractOnly: true,
        authorize: async () => ({ allowed: false }),
        fetch: s.fetch
      });
      expect((await adapter.ocrAdapter.recognize(input)).status).toBe("unavailable");
      expect(s.fetch).not.toHaveBeenCalled();
    }
  );
});
