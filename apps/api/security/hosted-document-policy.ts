import { budgetDigest } from "./operation-budget.js";
import type { PersistentExecutionConfiguration } from "./persistent-execution.js";
import {
  hostedDocumentDestination,
  hostedDocumentRequestHash,
  type HostedDocumentTransferRequest
} from "../documents/hosted-document-execution.js";

export const hostedPilotDocumentLimits = Object.freeze({
  model: "gpt-6-luna",
  maximumPages: 2,
  maximumInputBytes: 4 * 1024 * 1024,
  maximumOutputTokens: 4000,
  maximumCostMicrounits: 5_000_000,
  tariffVersion: "synthetic-20261130-luna-standard-brl-v1"
});
export type HostedSyntheticDocument = Readonly<{
  condominiumId: string;
  userId: string;
  contentSha256: string;
  mediaType: "application/pdf" | "image/jpeg" | "image/png";
  pageCount: number;
  maximumInputBytes: number;
}>;
export type HostedDocumentPolicy = Readonly<{
  version: 1;
  approvalReference: string;
  dataPolicyRevision: "synthetic-only";
  expiresAt: string;
  operationPolicyRevision: string;
  ocrModel: "gpt-6-luna";
  currency: "BRL";
  documents: readonly HostedSyntheticDocument[];
}>;
export type HostedDocumentConfiguration = Readonly<{
  policy: HostedDocumentPolicy;
  revision: string;
}>;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const digest = /^[a-f0-9]{64}$/u;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));
const invalid = () => new Error("Configuração documental hospedada inválida.");

export function hostedDocumentPolicyConfiguration(
  environment: NodeJS.ProcessEnv,
  parent: PersistentExecutionConfiguration | undefined,
  now: () => number = Date.now
): HostedDocumentConfiguration | undefined {
  const raw = environment.ALVITRA_HOSTED_DOCUMENT_POLICY;
  if (raw === undefined) return undefined;
  try {
    if (
      raw.length > 32_768 ||
      !parent ||
      environment.DEMO_MODE?.trim().toLowerCase() === "true" ||
      environment.DOCUMENT_WORKER_IN_API?.trim().toLowerCase() === "true" ||
      parent.policy.provider !== "openai" ||
      parent.policy.currency !== "BRL" ||
      parent.policy.dataPolicyRevision !== "synthetic-only"
    )
      throw invalid();
    const value: unknown = JSON.parse(raw);
    if (
      !object(value) ||
      !exact(value, [
        "version",
        "approvalReference",
        "dataPolicyRevision",
        "expiresAt",
        "operationPolicyRevision",
        "ocrModel",
        "currency",
        "documents"
      ]) ||
      value.version !== 1 ||
      typeof value.approvalReference !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/u.test(value.approvalReference) ||
      value.dataPolicyRevision !== "synthetic-only" ||
      value.currency !== "BRL" ||
      value.ocrModel !== hostedPilotDocumentLimits.model ||
      typeof value.operationPolicyRevision !== "string" ||
      !digest.test(value.operationPolicyRevision) ||
      value.operationPolicyRevision !== parent.revision ||
      typeof value.expiresAt !== "string" ||
      new Date(value.expiresAt).toISOString() !== value.expiresAt ||
      Date.parse(value.expiresAt) <= now() ||
      Date.parse(value.expiresAt) > Date.parse(parent.policy.expiresAt) ||
      !Array.isArray(value.documents) ||
      value.documents.length < 1 ||
      value.documents.length > 16
    )
      throw invalid();
    for (const entry of value.documents) {
      if (
        !object(entry) ||
        !exact(entry, [
          "condominiumId",
          "userId",
          "contentSha256",
          "mediaType",
          "pageCount",
          "maximumInputBytes"
        ]) ||
        typeof entry.condominiumId !== "string" ||
        !uuid.test(entry.condominiumId) ||
        typeof entry.userId !== "string" ||
        !uuid.test(entry.userId) ||
        !parent.policy.allowedUserIds.includes(entry.userId) ||
        typeof entry.contentSha256 !== "string" ||
        !digest.test(entry.contentSha256) ||
        !["application/pdf", "image/jpeg", "image/png"].includes(String(entry.mediaType)) ||
        !Number.isInteger(entry.pageCount) ||
        Number(entry.pageCount) < 1 ||
        Number(entry.pageCount) > hostedPilotDocumentLimits.maximumPages ||
        (entry.mediaType !== "application/pdf" && entry.pageCount !== 1) ||
        !Number.isSafeInteger(entry.maximumInputBytes) ||
        Number(entry.maximumInputBytes) < 1 ||
        Number(entry.maximumInputBytes) > hostedPilotDocumentLimits.maximumInputBytes
      )
        throw invalid();
    }
    const entries = value.documents as HostedSyntheticDocument[];
    if (
      new Set(entries.map((e) => JSON.stringify([e.condominiumId, e.userId, e.contentSha256])))
        .size !== entries.length
    )
      throw invalid();
    const policy = Object.freeze({
      ...value,
      documents: Object.freeze(entries.map((e) => Object.freeze({ ...e })))
    }) as HostedDocumentPolicy;
    return Object.freeze({ policy, revision: budgetDigest(policy) });
  } catch {
    throw invalid();
  }
}

export type HostedDocumentSource = Readonly<{
  condominiumId: string;
  documentVersionId: string;
  userId: string;
  contentSha256: string;
  mediaType: string;
  sizeBytes: number;
  membershipRevision: string;
}>;

/** Only metadata loaded under current worker/runtime contexts may be passed as source. */
export function authorizeHostedDocumentSource(
  configuration: HostedDocumentConfiguration,
  request: HostedDocumentTransferRequest,
  source: HostedDocumentSource,
  now: () => number = Date.now
) {
  const policy = configuration.policy;
  const version = request.documentVersions[0];
  const approved = policy.documents.find(
    (e) =>
      e.condominiumId === source.condominiumId &&
      e.userId === source.userId &&
      e.contentSha256 === source.contentSha256 &&
      e.mediaType === source.mediaType
  );
  const photo = source.mediaType === "image/jpeg" || source.mediaType === "image/png";
  const expectedProcessor = `${photo ? "photo-pdf-v1/" : ""}ocr-pages-v2/standard-low-${hostedPilotDocumentLimits.maximumOutputTokens}`;
  if (
    now() >= Date.parse(policy.expiresAt) ||
    !approved ||
    request.condominiumId !== source.condominiumId ||
    !Number.isSafeInteger(source.sizeBytes) ||
    source.sizeBytes < 1 ||
    source.sizeBytes > approved.maximumInputBytes ||
    request.destination !== hostedDocumentDestination ||
    request.model !== policy.ocrModel ||
    request.purpose !== (photo ? "photo_ocr" : "pdf_ocr") ||
    request.documentVersions.length !== 1 ||
    version?.id !== source.documentVersionId ||
    version.contentKind !== "original" ||
    version.contentSha256 !== source.contentSha256 ||
    (!photo && request.payloadSha256 !== source.contentSha256) ||
    !digest.test(request.payloadSha256) ||
    request.pageCount !== approved.pageCount ||
    request.maximumOutputTokens !== hostedPilotDocumentLimits.maximumOutputTokens ||
    !Number.isSafeInteger(request.inputBytes) ||
    request.inputBytes < 1 ||
    request.inputBytes > hostedPilotDocumentLimits.maximumInputBytes ||
    request.processorVersion !== expectedProcessor ||
    (request.userId !== undefined && request.userId !== source.userId) ||
    (request.membershipRevision !== undefined &&
      request.membershipRevision !== source.membershipRevision)
  )
    return { allowed: false as const };
  return {
    allowed: true as const,
    requestHash: hostedDocumentRequestHash(request),
    policyRevision: configuration.revision
  };
}
