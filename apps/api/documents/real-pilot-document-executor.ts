import {
  budgetDigest,
  type BudgetRequest,
  type BudgetScope
} from "../security/operation-budget.js";
import { hostedOperationId } from "../security/hosted-operation-budget.js";
import {
  createObservedConsumptionControls,
  type ObservedConsumptionPorts
} from "../security/observed-consumption.js";
import {
  assertRealPilotConfiguration,
  type RealPilotConfiguration
} from "../security/real-pilot-configuration.js";
import type { RealPilotRequestContext } from "../security/real-pilot-authorization.js";
import {
  HostedDocumentExecutionError,
  hostedDocumentDestination,
  hostedDocumentRequestHash,
  type HostedDocumentExecutor,
  type HostedDocumentTransferRequest
} from "./hosted-document-execution.js";
export type RealPilotDocumentSource = Readonly<{
  scope: Extract<BudgetScope, { kind: "tenant" }>;
  context: Extract<RealPilotRequestContext, { kind: "document" }>;
}>;
const denied = () => new HostedDocumentExecutionError("transfer_denied");
export function createRealPilotDocumentExecutor(options: {
  configuration: RealPilotConfiguration;
  ports: ObservedConsumptionPorts;
  resolveSource(request: HostedDocumentTransferRequest): Promise<RealPilotDocumentSource>;
  authorize(request: BudgetRequest, context: RealPilotRequestContext): Promise<boolean>;
  now?: () => number;
}): HostedDocumentExecutor {
  assertRealPilotConfiguration(options.configuration);
  const { capabilities, observed } = options.configuration;
  return {
    async execute<T>(
      raw: HostedDocumentTransferRequest,
      operation: (signal: AbortSignal) => Promise<T>,
      callerSignal?: AbortSignal
    ): Promise<T> {
      const request = structuredClone(raw);
      const limit = capabilities.ocr;
      const version = request.documentVersions[0];
      if (
        !["pdf_ocr", "photo_ocr"].includes(request.purpose) ||
        request.destination !== hostedDocumentDestination ||
        request.model !== limit.model ||
        request.documentVersions.length !== 1 ||
        version?.contentKind !== "original" ||
        !/^[a-f0-9]{64}$/u.test(version.contentSha256) ||
        !/^[a-f0-9]{64}$/u.test(request.payloadSha256) ||
        !Number.isSafeInteger(request.inputBytes) ||
        request.inputBytes < 1 ||
        request.inputBytes > limit.maximumInputBytes ||
        !Number.isSafeInteger(request.pageCount) ||
        request.pageCount < 1 ||
        request.pageCount > limit.maximumPages ||
        (request.purpose === "photo_ocr" && request.pageCount !== 1) ||
        request.maximumOutputTokens !== limit.maximumOutputTokens
      )
        throw denied();
      const signal = callerSignal
        ? AbortSignal.any([callerSignal, AbortSignal.timeout(60000)])
        : AbortSignal.timeout(60000);
      signal.throwIfAborted();
      const source = structuredClone(await options.resolveSource(request));
      const matches = (value: RealPilotDocumentSource) =>
        budgetDigest(value) === budgetDigest(source) &&
        value.scope.condominiumId === request.condominiumId &&
        capabilities.allowedUserIds.includes(value.scope.userId) &&
        value.context.documentVersionId === version.id &&
        value.context.contentSha256 === version.contentSha256 &&
        (request.purpose === "pdf_ocr"
          ? value.context.mediaType === "application/pdf"
          : ["image/jpeg", "image/png"].includes(value.context.mediaType));
      if (!matches(source)) throw denied();
      const requestHash = hostedDocumentRequestHash(request);
      const proof: BudgetRequest = {
        scope: source.scope,
        operationId: hostedOperationId(request.condominiumId, requestHash),
        kind: request.purpose as "pdf_ocr" | "photo_ocr",
        payloadHash: requestHash,
        policyRevision: observed.consumption.revision,
        maximumCostMicrounits: limit.maximumCostMicrounits
      };
      const permit = async () => {
        signal.throwIfAborted();
        if (
          !matches(await options.resolveSource(request)) ||
          !(await options.authorize(proof, source.context)) ||
          !matches(await options.resolveSource(request))
        )
          throw denied();
        signal.throwIfAborted();
      };
      const controls = createObservedConsumptionControls({
        policy: observed.consumption,
        ports: options.ports,
        authorize: async (candidate) => {
          if (budgetDigest(candidate) !== budgetDigest(proof)) return false;
          await permit();
          return true;
        },
        ...(options.now ? { now: () => new Date(options.now!()) } : {})
      });
      const result = await controls.executeDocument(
        {
          request: proof,
          key: {
            condominiumId: request.condominiumId,
            requestHash,
            policyRevision: observed.consumption.revision,
            documentVersionIds: [version.id]
          },
          quote: {
            currency: "USD",
            tariffVersion: limit.estimateReference,
            maximumCostMicrounits: limit.maximumCostMicrounits
          }
        },
        async () => {
          await permit();
          const value = await operation(signal);
          await permit();
          return value;
        }
      );
      await permit();
      return result;
    }
  };
}
