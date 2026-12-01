import { describe, expect, it } from "vitest";
import {
  authorizeHostedDocumentSource,
  hostedDocumentPolicyConfiguration
} from "../../apps/api/security/hosted-document-policy.js";
import { hostedDocumentRequestHash } from "../../apps/api/documents/hosted-document-execution.js";
import {
  documentTestConfiguration,
  documentTestEnvironment,
  documentTestNow,
  documentTestParent,
  documentTestPolicy,
  documentTestRequest,
  documentTestSource
} from "../fixtures/hosted-document-policy.js";

describe("Spec 081 — manifesto documental privado", () => {
  it("AC-8101: sem manifesto conserva negativa e uma configuração válida é imutável", () => {
    expect(hostedDocumentPolicyConfiguration({}, undefined)).toBeUndefined();
    const config = documentTestConfiguration();
    expect(config.policy).toEqual(documentTestPolicy);
    expect(Object.isFrozen(config.policy.documents[0])).toBe(true);
  });
  it.each<[string, unknown]>([
    ["campo extra", { ...documentTestPolicy, allowReal: true }],
    ["versão", { ...documentTestPolicy, version: 2 }],
    ["aprovação", { ...documentTestPolicy, approvalReference: "" }],
    ["política de dados", { ...documentTestPolicy, dataPolicyRevision: "real" }],
    ["USD", { ...documentTestPolicy, currency: "USD" }],
    ["Gemini", { ...documentTestPolicy, ocrModel: "gemini-3.5-flash-lite" }],
    ["revisão alheia", { ...documentTestPolicy, operationPolicyRevision: "a".repeat(64) }],
    ["revisão inválida", { ...documentTestPolicy, operationPolicyRevision: "" }],
    ["data inválida", { ...documentTestPolicy, expiresAt: "invalid" }],
    ["data não canônica", { ...documentTestPolicy, expiresAt: "2026-12-01" }],
    ["expirada", { ...documentTestPolicy, expiresAt: "2026-11-29T12:00:00.000Z" }],
    ["posterior ao pai", { ...documentTestPolicy, expiresAt: "2026-12-03T12:00:00.000Z" }],
    ["sem arquivos", { ...documentTestPolicy, documents: [] }],
    [
      "duplicata",
      {
        ...documentTestPolicy,
        documents: [...documentTestPolicy.documents, ...documentTestPolicy.documents]
      }
    ],
    ...[
      null,
      { ...documentTestPolicy.documents[0], extra: true },
      { ...documentTestPolicy.documents[0], userId: "55555555-5555-4555-8555-555555555555" },
      { ...documentTestPolicy.documents[0], condominiumId: "invalid" },
      { ...documentTestPolicy.documents[0], contentSha256: "not-a-hash" },
      { ...documentTestPolicy.documents[0], mediaType: "text/plain" },
      { ...documentTestPolicy.documents[0], pageCount: 0 },
      { ...documentTestPolicy.documents[0], pageCount: 2 },
      { ...documentTestPolicy.documents[0], pageCount: 3 },
      { ...documentTestPolicy.documents[0], maximumInputBytes: 0 },
      { ...documentTestPolicy.documents[0], maximumInputBytes: 4 * 1024 * 1024 + 1 }
    ].map((entry, i): [string, unknown] => [
      `arquivo inválido ${i}`,
      { ...documentTestPolicy, documents: [entry] }
    ])
  ])("AC-8101: recusa %s antes de qualquer pool", (_label, policy) => {
    expect(() =>
      hostedDocumentPolicyConfiguration(
        documentTestEnvironment(policy),
        documentTestParent,
        () => documentTestNow
      )
    ).toThrow("Configuração documental hospedada inválida.");
  });
  it.each([
    { ALVITRA_HOSTED_DOCUMENT_POLICY: "{" },
    { ALVITRA_HOSTED_DOCUMENT_POLICY: "a".repeat(32_769) },
    { DEMO_MODE: "true" },
    { DOCUMENT_WORKER_IN_API: "true" }
  ])("AC-8101: configuração inválida/embutida nega startup: %j", (override) => {
    expect(() =>
      hostedDocumentPolicyConfiguration(
        { ...documentTestEnvironment(), ...override },
        documentTestParent,
        () => documentTestNow
      )
    ).toThrow();
  });
  it.each([
    undefined,
    {
      ...documentTestParent,
      policy: { ...documentTestParent.policy, provider: "gemini" as const }
    },
    { ...documentTestParent, policy: { ...documentTestParent.policy, currency: "USD" as const } },
    { ...documentTestParent, policy: { ...documentTestParent.policy, dataPolicyRevision: "real" } }
  ])("AC-8101: pai ausente/incompatível não autoriza arquivo", (parent) => {
    expect(() =>
      hostedDocumentPolicyConfiguration(documentTestEnvironment(), parent, () => documentTestNow)
    ).toThrow();
  });
  it("AC-8102: autoriza metadados exatos com hash documental distinto do orçamento", () => {
    const config = documentTestConfiguration();
    const decision = authorizeHostedDocumentSource(
      config,
      documentTestRequest,
      documentTestSource,
      () => documentTestNow
    );
    expect(decision).toEqual({
      allowed: true,
      requestHash: hostedDocumentRequestHash(documentTestRequest),
      policyRevision: config.revision
    });
    expect(config.revision).not.toBe(config.policy.operationPolicyRevision);
  });
  it.each([
    { condominiumId: "different" },
    { documentVersionId: "different" },
    { userId: "different" },
    { contentSha256: "b".repeat(64) },
    { mediaType: "image/jpeg" },
    { sizeBytes: 0 },
    { sizeBytes: 4 * 1024 * 1024 + 1 }
  ])("AC-8102: fonte incompatível é negada: %j", (change) => {
    expect(
      authorizeHostedDocumentSource(
        documentTestConfiguration(),
        documentTestRequest,
        { ...documentTestSource, ...change },
        () => documentTestNow
      ).allowed
    ).toBe(false);
  });
  it.each([
    { condominiumId: "other" },
    { purpose: "photo_analysis" as const },
    { model: "gpt-6.1-sol" },
    { pageCount: 2 },
    { maximumOutputTokens: 16_000 },
    { inputBytes: 0 },
    { inputBytes: 4 * 1024 * 1024 + 1 },
    { payloadSha256: "bad" },
    { processorVersion: "ocr-pages-v1" },
    { userId: "other" },
    { membershipRevision: "old" },
    { documentVersions: [] },
    {
      documentVersions: [
        { ...documentTestRequest.documentVersions[0]!, contentKind: "evidence_bundle" as const }
      ]
    },
    { documentVersions: [{ ...documentTestRequest.documentVersions[0]!, id: "other" }] }
  ])("AC-8102: pedido alterado é negado: %j", (change) => {
    expect(
      authorizeHostedDocumentSource(
        documentTestConfiguration(),
        { ...documentTestRequest, ...change },
        documentTestSource,
        () => documentTestNow
      ).allowed
    ).toBe(false);
  });
  it("AC-8102: expiração também impede reuso depois do startup", () => {
    expect(
      authorizeHostedDocumentSource(
        documentTestConfiguration(),
        documentTestRequest,
        documentTestSource,
        () => Date.parse(documentTestPolicy.expiresAt)
      ).allowed
    ).toBe(false);
  });
  it("AC-8103: PDF mantém hash do payload igual ao original e exatamente suas duas páginas", () => {
    const policy = {
      ...documentTestPolicy,
      documents: [
        { ...documentTestPolicy.documents[0]!, mediaType: "application/pdf", pageCount: 2 }
      ]
    };
    const config = hostedDocumentPolicyConfiguration(
      documentTestEnvironment(policy),
      documentTestParent,
      () => documentTestNow
    )!;
    const request = {
      ...documentTestRequest,
      purpose: "pdf_ocr" as const,
      pageCount: 2,
      payloadSha256: documentTestSource.contentSha256,
      processorVersion: "ocr-pages-v2/standard-low-4000"
    };
    const source = { ...documentTestSource, mediaType: "application/pdf" };
    expect(
      authorizeHostedDocumentSource(config, request, source, () => documentTestNow).allowed
    ).toBe(true);
    expect(
      authorizeHostedDocumentSource(
        config,
        { ...request, payloadSha256: "d".repeat(64) },
        source,
        () => documentTestNow
      ).allowed
    ).toBe(false);
  });
});
