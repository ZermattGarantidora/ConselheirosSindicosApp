import type { DocumentAuthoringModel } from "./document-authoring.js";
import type { AuthorizedCondominiumContext } from "../identity/authorized-condominium-context.js";
import { DocumentDraftError } from "./document-drafts.js";
import { authoringHash, authoringLimits } from "./document-authoring-contract.js";
import {
  documentPlanSchema,
  documentReviewSchema,
  documentWritingPrompt,
  documentReviewPrompt
} from "./document-authoring-prompt.js";
import { sendHostedAuthoringRequest } from "./hosted-authoring-model.js";
import {
  budgetDigest,
  createBudgetedOperationRunner,
  type BudgetRequest,
  type OperationBudgetStore
} from "../security/operation-budget.js";
import {
  assertRealPilotConfiguration,
  type RealPilotConfiguration
} from "../security/real-pilot-configuration.js";
import { observedPolicyIsCurrent } from "../security/observed-consumption-state.js";
import type { RealPilotRequestContext } from "../security/real-pilot-authorization.js";
type Input = Parameters<DocumentAuthoringModel["complete"]>[0];
const fail = (): never => {
  throw new DocumentDraftError(
    503,
    "A redação não tem resultado confirmado. Consulte o mesmo pedido antes de tentar novamente."
  );
};
export function createRealPilotAuthoringModel(options: {
  configuration: RealPilotConfiguration;
  apiKey: string;
  store: OperationBudgetStore;
  resolveScope(scope: Input["scope"]): Promise<AuthorizedCondominiumContext>;
  sourcesAreCurrent(input: Input, current: AuthorizedCondominiumContext): Promise<boolean>;
  authorize(request: BudgetRequest, context: RealPilotRequestContext): Promise<boolean>;
  now?: () => number;
  fetch?: typeof globalThis.fetch;
}): DocumentAuthoringModel {
  assertRealPilotConfiguration(options.configuration);
  const { observed, capabilities } = options.configuration;
  const now = options.now ?? Date.now;
  return {
    enabled: true,
    key: `openai-real:${capabilities.authoring.model}:document-authoring-v1:${capabilities.revision}`,
    async complete(raw) {
      const input: Input = {
        ...raw,
        scope: structuredClone(raw.scope),
        data: structuredClone(raw.data),
        signal: AbortSignal.any([raw.signal, AbortSignal.timeout(30000)])
      };
      try {
        const sources = input.data.sources as { kind: string; documentVersionId?: string }[];
        if (
          !["write", "review"].includes(input.phase) ||
          !/^[a-f0-9]{64}$/u.test(input.operationId) ||
          !Array.isArray(sources) ||
          input.data.sourceHash !== authoringHash(sources) ||
          sources.some((s) => !s || !["document", "user_report"].includes(s.kind)) ||
          !options.apiKey.trim()
        )
          return fail();
        const body = {
          model: capabilities.authoring.model,
          store: false,
          background: false,
          tools: [],
          tool_choice: "none",
          reasoning: { effort: "low" },
          max_output_tokens: 4000,
          input: [
            {
              role: "system",
              content: input.phase === "write" ? documentWritingPrompt : documentReviewPrompt
            },
            { role: "user", content: JSON.stringify(input.data) }
          ],
          text: {
            format: {
              type: "json_schema",
              name: `document_authoring_${input.phase}`,
              strict: true,
              schema: input.phase === "write" ? documentPlanSchema : documentReviewSchema
            }
          }
        };
        const payload = JSON.stringify(body);
        if (Buffer.byteLength(payload) > authoringLimits.requestBytes) return fail();
        const current = await options.resolveScope(input.scope);
        const matches = (c: AuthorizedCondominiumContext) =>
          c.userId === input.scope.userId &&
          c.condominiumId === input.scope.condominiumId &&
          c.membershipRevision === current.membershipRevision &&
          c.permissions.includes("document:read") &&
          c.permissions.includes("document:upload");
        if (!matches(current) || !capabilities.allowedUserIds.includes(current.userId))
          return fail();
        // Same logical identity as the existing hosted adapter; no policy/mode/payload in the ID.
        const id = budgetDigest([
          "hosted-authoring-v1",
          input.scope,
          input.operationId,
          input.phase
        ]).slice(0, 32);
        const proof: BudgetRequest = {
          scope: {
            kind: "tenant",
            userId: current.userId,
            condominiumId: current.condominiumId,
            membershipRevision: current.membershipRevision
          },
          operationId: `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`,
          kind: input.phase === "write" ? "document_write" : "document_review",
          payloadHash: budgetDigest([capabilities.revision, input.scope, payload]),
          policyRevision: observed.consumption.revision,
          maximumCostMicrounits:
            input.phase === "write"
              ? capabilities.authoring.writeMaximumCostMicrounits
              : capabilities.authoring.reviewMaximumCostMicrounits
        };
        const context: RealPilotRequestContext = {
          kind: "authoring",
          chatId: input.scope.chatId,
          sourceHash: String(input.data.sourceHash),
          documentVersionIds: [
            ...new Set(
              sources.filter((s) => s.kind === "document").map((s) => s.documentVersionId!)
            )
          ]
        };
        const permit = async () => {
          input.signal.throwIfAborted();
          if (
            !observedPolicyIsCurrent(observed.consumption, now()) ||
            !(await options.authorize(proof, context)) ||
            !matches(await options.resolveScope(input.scope)) ||
            !(await options.sourcesAreCurrent(input, current)) ||
            !(await options.authorize(proof, context)) ||
            // The last SQL admission can commit after context/source revocation.
            // Revalidate both after that await before dispatch and before delivery.
            !matches(await options.resolveScope(input.scope)) ||
            !(await options.sourcesAreCurrent(input, current)) ||
            !observedPolicyIsCurrent(observed.consumption, now())
          )
            return fail();
          input.signal.throwIfAborted();
        };
        const runner = createBudgetedOperationRunner({
          store: {
            mutate: async (...args) => {
              const value = await options.store.mutate(...args);
              if (value.receipt.currency !== "USD") return fail();
              return value;
            }
          },
          authorize: async () => {
            await permit();
            return true;
          }
        });
        return await runner.execute(proof, async () => {
          await permit();
          const value = await sendHostedAuthoringRequest(
            payload,
            options.apiKey,
            input.signal,
            options.fetch ?? globalThis.fetch
          );
          await permit();
          return {
            value,
            outputHash: budgetDigest(value),
            actualCostMicrounits: proof.maximumCostMicrounits
          };
        });
      } catch {
        return fail();
      }
    }
  };
}
