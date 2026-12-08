import { describe, it, expect, vi } from "vitest";
import { realPilotFixture } from "../fixtures/real-pilot.js";
import {
  observedFixtureNow,
  observedFixtureCondominium,
  observedFixtureUser
} from "../fixtures/observed-execution.js";
import { createSyntheticObservedConsumption } from "../../apps/api/security/observed-consumption.js";
import {
  createRealPilotDocumentExecutor,
  type RealPilotDocumentSource
} from "../../apps/api/documents/real-pilot-document-executor.js";
import {
  hostedDocumentDestination,
  type HostedDocumentTransferRequest
} from "../../apps/api/documents/hosted-document-execution.js";

function harness() {
  const f = realPilotFixture();
  let allowed = true;
  const ledger = createSyntheticObservedConsumption({
    confirmation: "synthetic-only",
    policy: f.input.consumptionPolicy,
    authorizeOperation: async () => true,
    authorizeHostedCall: async () => true,
    now: () => new Date(observedFixtureNow)
  });
  const source: RealPilotDocumentSource = {
    scope: {
      kind: "tenant",
      userId: observedFixtureUser,
      condominiumId: observedFixtureCondominium,
      membershipRevision: "synthetic-member"
    },
    context: {
      kind: "document",
      jobId: "44444444-4444-4444-8444-444444444444",
      attemptCount: 1,
      documentVersionId: "55555555-5555-4555-8555-555555555555",
      contentSha256: "a".repeat(64),
      mediaType: "application/pdf",
      sizeBytes: 100
    }
  };
  const request: HostedDocumentTransferRequest = {
    purpose: "pdf_ocr",
    destination: hostedDocumentDestination,
    model: "gpt-5.6-luna",
    condominiumId: observedFixtureCondominium,
    documentVersions: [
      {
        id: source.context.documentVersionId,
        contentKind: "original",
        contentSha256: source.context.contentSha256
      }
    ],
    payloadSha256: "b".repeat(64),
    inputBytes: 100,
    pageCount: 2,
    maximumOutputTokens: 4000,
    processorVersion: "synthetic-ocr"
  };
  const resolveSource = vi.fn(async () => structuredClone(source));
  const authorize = vi.fn(async () => allowed);
  const make = () =>
    createRealPilotDocumentExecutor({
      configuration: f.configuration,
      ports: ledger.ports,
      resolveSource,
      authorize,
      now: () => observedFixtureNow
    });
  return {
    ...f,
    ledger,
    source,
    request,
    resolveSource,
    authorize,
    make,
    revoke: () => {
      allowed = false;
    }
  };
}
describe("Spec 088 — OCR real com consumo observado e transporte simulado", () => {
  it("AC-8804/09: uma execução, replay de ledger após nova instância e nenhuma cobrança inferida", async () => {
    const h = harness(),
      effect = vi.fn(async () => ({ text: "FICTÍCIO. Duas páginas completas." }));
    expect(await h.make().execute(h.request, effect)).toEqual({
      text: "FICTÍCIO. Duas páginas completas."
    });
    expect(await h.make().execute(h.request, effect)).toEqual({
      text: "FICTÍCIO. Duas páginas completas."
    });
    expect(effect).toHaveBeenCalledTimes(1);
    const state = await h.ledger.snapshot();
    expect(state.operations).toHaveLength(1);
    expect(state.hosted.calls).toHaveLength(1);
    expect(state.operations[0]).toMatchObject({
      currency: "USD",
      state: "completed",
      actualCostMicrounits: 30
    });
    expect(state.hosted.calls[0]).toMatchObject({
      currency: "USD",
      status: "completed",
      tariffVersion: "synthetic-ocr-quote"
    });
    h.revoke();
    await expect(h.make().execute(h.request, effect)).rejects.toBeDefined();
    expect(effect).toHaveBeenCalledTimes(1);
  });
  it.each([
    "purpose",
    "destination",
    "model",
    "pages",
    "photo-pages",
    "input",
    "tokens",
    "hash",
    "version",
    "source-tenant",
    "source-hash",
    "source-user",
    "source-media"
  ])("AC-8804: %s impede transporte", async (kind) => {
    const h = harness();
    let request = h.request;
    if (kind === "purpose") request = { ...request, purpose: "photo_analysis" };
    if (kind === "destination")
      request = { ...request, destination: "https://api.openai.com/v1/embeddings" };
    if (kind === "model") request = { ...request, model: "other" };
    if (kind === "pages") request = { ...request, pageCount: 11 };
    if (kind === "photo-pages") request = { ...request, purpose: "photo_ocr", pageCount: 2 };
    if (kind === "input") request = { ...request, inputBytes: 0 };
    if (kind === "tokens") request = { ...request, maximumOutputTokens: 500 };
    if (kind === "hash") request = { ...request, payloadSha256: "invalid" };
    if (kind === "version") request = { ...request, documentVersions: [] };
    if (kind === "source-tenant")
      h.resolveSource.mockResolvedValue({
        ...h.source,
        scope: { ...h.source.scope, condominiumId: "other" }
      });
    if (kind === "source-hash")
      h.resolveSource.mockResolvedValue({
        ...h.source,
        context: { ...h.source.context, contentSha256: "c".repeat(64) }
      });
    if (kind === "source-user")
      h.resolveSource.mockResolvedValue({
        ...h.source,
        scope: { ...h.source.scope, userId: "other" }
      });
    if (kind === "source-media")
      h.resolveSource.mockResolvedValue({
        ...h.source,
        context: { ...h.source.context, mediaType: "image/jpeg" }
      });
    const effect = vi.fn(async () => "FICTICIO");
    await expect(h.make().execute(request, effect)).rejects.toBeDefined();
    expect(effect).not.toHaveBeenCalled();
  });
  it("AC-8804: foto documental usa a mesma cerca, sem análise visual ou embeddings implícitos", async () => {
    const h = harness();
    h.resolveSource.mockResolvedValue({
      ...h.source,
      context: { ...h.source.context, mediaType: "image/png" }
    });
    const effect = vi.fn(async () => "FICTÍCIO. Foto lida.");
    expect(
      await h.make().execute({ ...h.request, purpose: "photo_ocr", pageCount: 1 }, effect)
    ).toContain("Foto");
    expect(effect).toHaveBeenCalledTimes(1);
  });
  it("AC-8803/04: revogação após dispatch preserva unknown/uncertain e impede envio", async () => {
    const h = harness(),
      dispatch = h.ledger.ports.callLedger.dispatch;
    h.ledger.ports.callLedger.dispatch = async (...args) => {
      await dispatch(...args);
      h.revoke();
    };
    const effect = vi.fn(async () => "FICTICIO");
    await expect(h.make().execute(h.request, effect)).rejects.toBeDefined();
    expect(effect).not.toHaveBeenCalled();
    const state = await h.ledger.snapshot();
    expect(state.operations[0]?.state).toBe("unknown");
    expect(state.hosted.calls[0]?.status).toBe("uncertain");
  });
  it("AC-8804: ACK perdido, lease/membership alterado e sinal cancelado não autorizam retry", async () => {
    const h = harness(),
      effect = vi.fn(async () => {
        throw Error("FICTICIO ACK perdido");
      });
    await expect(h.make().execute(h.request, effect)).rejects.toThrow();
    await expect(h.make().execute(h.request, effect)).rejects.toThrow();
    expect(effect).toHaveBeenCalledTimes(1);
    const other = harness();
    other.resolveSource.mockResolvedValueOnce(other.source).mockResolvedValue({
      ...other.source,
      context: { ...other.source.context, attemptCount: 2 }
    });
    const blocked = vi.fn(async () => "FICTICIO");
    await expect(other.make().execute(other.request, blocked)).rejects.toBeDefined();
    expect(blocked).not.toHaveBeenCalled();
    const controller = new AbortController();
    controller.abort();
    await expect(
      harness().make().execute(h.request, blocked, controller.signal)
    ).rejects.toBeDefined();
  });
});
