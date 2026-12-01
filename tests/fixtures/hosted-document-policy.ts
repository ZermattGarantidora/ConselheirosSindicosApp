import { createHash } from "node:crypto";
import { budgetDigest } from "../../apps/api/security/operation-budget.js";
import { persistentExecutionConfiguration } from "../../apps/api/security/persistent-execution.js";
import {
  hostedDocumentPolicyConfiguration,
  type HostedDocumentPolicy
} from "../../apps/api/security/hosted-document-policy.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import {
  hostedDocumentDestination,
  type HostedDocumentTransferRequest
} from "../../apps/api/documents/hosted-document-execution.js";
import { syntheticDocumentPng } from "./synthetic-document-photo.js";

export const documentTestNow = Date.parse("2026-11-30T12:00:00.000Z");
export const documentTestIds = {
  userId: "11111111-1111-4111-8111-111111111111",
  condominiumId: createCondominiumId("22222222-2222-4222-8222-222222222222"),
  versionId: "33333333-3333-4333-8333-333333333333",
  jobId: "44444444-4444-4444-8444-444444444444"
};
export const documentTestContent = syntheticDocumentPng();
export const documentTestHash = createHash("sha256").update(documentTestContent).digest("hex");
export const documentTestParentPolicy = {
  version: 1,
  approvalReference: "synthetic-parent",
  dataPolicyRevision: "synthetic-only",
  expiresAt: "2026-12-02T23:59:59.000Z",
  currency: "BRL",
  allowedUserIds: [documentTestIds.userId],
  provider: "openai",
  answerModel: "gpt-6.1-sol",
  maximumCostMicrounits: { setup: 5_000_000, question: 5_000_000, upload: 0 }
};
export const documentTestPolicy: HostedDocumentPolicy = {
  version: 1,
  approvalReference: "synthetic-documents",
  dataPolicyRevision: "synthetic-only",
  expiresAt: documentTestParentPolicy.expiresAt,
  operationPolicyRevision: budgetDigest(documentTestParentPolicy),
  ocrModel: "gpt-6-luna",
  currency: "BRL",
  documents: [
    {
      condominiumId: documentTestIds.condominiumId,
      userId: documentTestIds.userId,
      contentSha256: documentTestHash,
      mediaType: "image/png",
      pageCount: 1,
      maximumInputBytes: 4 * 1024 * 1024
    }
  ]
};
export function documentTestEnvironment(policy: unknown = documentTestPolicy): NodeJS.ProcessEnv {
  return {
    OPENAI_API_KEY: "synthetic-key",
    OPENAI_ANSWER_ENABLED: "true",
    GEMINI_ENABLED: "false",
    OPENAI_ANSWER_ROUTING: "single",
    OPENAI_ANSWER_MODEL: "gpt-6.1-sol",
    ALVITRA_PERSISTENT_EXECUTION_POLICY: JSON.stringify(documentTestParentPolicy),
    ALVITRA_HOSTED_DOCUMENT_POLICY: JSON.stringify(policy)
  };
}
export const documentTestParent = persistentExecutionConfiguration(documentTestEnvironment())!;
export const documentTestConfiguration = () =>
  hostedDocumentPolicyConfiguration(
    documentTestEnvironment(),
    documentTestParent,
    () => documentTestNow
  )!;
export const documentTestJob = {
  condominiumId: documentTestIds.condominiumId,
  documentVersionId: documentTestIds.versionId,
  jobId: documentTestIds.jobId,
  attemptCount: 1
};
export const documentTestSource = {
  condominiumId: documentTestIds.condominiumId,
  documentVersionId: documentTestIds.versionId,
  userId: documentTestIds.userId,
  contentSha256: documentTestHash,
  mediaType: "image/png",
  sizeBytes: documentTestContent.length,
  membershipRevision: "synthetic-membership"
};
export const documentTestRequest: HostedDocumentTransferRequest = {
  purpose: "photo_ocr",
  destination: hostedDocumentDestination,
  model: "gpt-6-luna",
  condominiumId: documentTestIds.condominiumId,
  documentVersions: [
    { id: documentTestIds.versionId, contentKind: "original", contentSha256: documentTestHash }
  ],
  payloadSha256: "a".repeat(64),
  inputBytes: 1000,
  pageCount: 1,
  maximumOutputTokens: 4000,
  processorVersion: "photo-pdf-v1/ocr-pages-v2/standard-low-4000"
};
