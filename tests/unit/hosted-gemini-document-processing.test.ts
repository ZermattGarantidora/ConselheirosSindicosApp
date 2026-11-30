import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHostedGeminiDocumentProcessingAdapters } from "../../apps/api/documents/hosted-gemini-document-processing.js";
import { createSyntheticFileHostedCallLedger } from "../../apps/api/documents/synthetic-file-hosted-call-ledger.js";
import { hostedDocumentRequestHash } from "../../apps/api/documents/hosted-document-execution.js";
import { createBudgetedHostedDocumentControls } from "../../apps/api/security/hosted-operation-budget.js";
import { createLocalOperationBudgetStore } from "../../apps/api/security/local-operation-budget-store.js";
import { budgetDigest } from "../../apps/api/security/operation-budget.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import {
  syntheticDocumentPng,
  syntheticPhotoTranscript
} from "../fixtures/synthetic-document-photo.js";
let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "alvitra-visual-brl-"));
});
afterEach(async () => {
  if (
    resolve(dirname(directory)) !== resolve(tmpdir()) ||
    !basename(directory).startsWith("alvitra-visual-brl-")
  )
    throw new Error();
  await rm(directory, { recursive: true, force: true });
});
const scope = {
  kind: "tenant" as const,
  userId: "11111111-1111-4111-8111-111111111111",
  condominiumId: "22222222-2222-4222-8222-222222222222",
  membershipRevision: "synthetic"
};
const input = {
  condominiumId: createCondominiumId(scope.condominiumId),
  documentVersionId: "synthetic-photo",
  mediaType: "image/png" as const,
  content: syntheticDocumentPng()
};
const tariff = {
  currency: "BRL" as const,
  tariffVersion: "synthetic-brl",
  maximumCostMicrounits: 10,
  tenantDailyLimitMicrounits: 100,
  globalDailyLimitMicrounits: 100
};
const fetch = () =>
  vi.fn<typeof globalThis.fetch>(
    async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      pages: [
                        {
                          pageIndex: 0,
                          extractedText: syntheticPhotoTranscript,
                          qualityScore: 0.99
                        }
                      ]
                    })
                  }
                ]
              }
            }
          ]
        })
      )
  );
function controls(currency: "USD" | "BRL" = "BRL", tariffCurrency: "USD" | "BRL" = "BRL") {
  return createBudgetedHostedDocumentControls({
    currency: "BRL",
    ledger: createSyntheticFileHostedCallLedger({
      directory: join(directory, "ledger"),
      confirmation: "synthetic-only"
    }),
    budget: () => ({ ...tariff, currency: tariffCurrency }),
    resolveScope: async () => scope,
    store: createLocalOperationBudgetStore({
      directory: join(directory, "budget"),
      confirmation: "synthetic-only",
      policy: {
        enabled: true,
        revision: budgetDigest("synthetic-policy"),
        currency,
        scopeDailyCost: 20,
        globalDailyCost: 20,
        scopeDailyOperations: 3,
        globalDailyOperations: 3,
        scopeConcurrent: 1,
        globalConcurrent: 1
      }
    }),
    authorize: async (request) => ({
      allowed: true,
      requestHash: hostedDocumentRequestHash(request),
      policyRevision: "synthetic-policy"
    })
  });
}
describe("Spec 079 — composição de foto e orçamento BRL", () => {
  it("não aceita a exceção de contrato sintético sem ledger pela fábrica Gemini", async () => {
    const transport = fetch();
    const legacyContractOptions = { syntheticContractOnly: true };
    const adapters = createHostedGeminiDocumentProcessingAdapters({
      apiKey: "synthetic",
      ocrModel: "synthetic-model",
      fetch: transport,
      ...legacyContractOptions,
      authorize: async (request) => ({
        allowed: true,
        requestHash: hostedDocumentRequestHash(request),
        policyRevision: "synthetic-policy"
      })
    });
    expect((await adapters.ocrAdapter.recognize({ ...input, expectedPageCount: 1 })).status).toBe(
      "unavailable"
    );
    expect(transport).not.toHaveBeenCalled();
  });
  it("nega fábrica sem controles e mantém defaults negativos", async () => {
    const transport = fetch();
    const adapters = createHostedGeminiDocumentProcessingAdapters({
      apiKey: "synthetic",
      ocrModel: "synthetic",
      fetch: transport
    });
    expect((await adapters.ocrAdapter.recognize({ ...input, expectedPageCount: 1 })).status).toBe(
      "unavailable"
    );
    expect(transport).not.toHaveBeenCalled();
    expect(
      (await createHostedGeminiDocumentProcessingAdapters().ocrAdapter.recognize(input)).status
    ).toBe("unavailable");
  });
  it("converte a foto integral, usa o destino Gemini e recupera resultado durável sem outra reserva", async () => {
    const transport = fetch();
    const create = () =>
      createHostedGeminiDocumentProcessingAdapters({
        apiKey: "synthetic",
        ocrModel: "synthetic-model",
        fetch: transport,
        ...controls()
      });
    const result = await create().photoOcrAdapter!.recognize(input);
    expect(result).toMatchObject({
      status: "completed",
      pages: [{ pageIndex: 0, extractedText: syntheticPhotoTranscript }]
    });
    expect(await create().photoOcrAdapter!.recognize(input)).toEqual(result);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(String(transport.mock.calls[0]![0])).toContain("generativelanguage.googleapis.com");
    const request = JSON.parse(String(transport.mock.calls[0]![1]!.body));
    expect(
      Buffer.from(request.contents[0].parts[1].inlineData.data, "base64").subarray(0, 5).toString()
    ).toBe("%PDF-");
  });
  it("política autoritativa em USD nega transporte da tarifa BRL", async () => {
    const transport = fetch();
    const adapters = createHostedGeminiDocumentProcessingAdapters({
      apiKey: "synthetic",
      ocrModel: "synthetic-model",
      fetch: transport,
      ...controls("USD")
    });
    expect((await adapters.photoOcrAdapter!.recognize(input)).status).toBe("unavailable");
    expect(transport).not.toHaveBeenCalled();
  });
  it("nega autorização atual e tarifa de moeda diferente antes do envio", async () => {
    const transport = fetch();
    for (const override of [
      { ...controls(), authorize: async () => ({ allowed: false as const }) },
      controls("BRL", "USD")
    ]) {
      const adapters = createHostedGeminiDocumentProcessingAdapters({
        apiKey: "synthetic",
        ocrModel: "synthetic-model",
        fetch: transport,
        ...controls(),
        ...override
      });
      expect((await adapters.photoOcrAdapter!.recognize(input)).status).toBe("unavailable");
    }
    expect(transport).not.toHaveBeenCalled();
  });
});
