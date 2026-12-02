import type { Pool } from "pg";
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
import { hostedAuthoringConfiguration } from "./hosted-authoring-policy.js";
import {
  createPersistentBudgetAuthorizer,
  type PersistentExecutionConfiguration
} from "../security/persistent-execution.js";
import { createPostgresOperationBudgetStore } from "../security/postgres-operation-budget-store.js";
import {
  budgetDigest,
  createBudgetedOperationRunner,
  type OperationBudgetStore
} from "../security/operation-budget.js";

const endpoint = "https://api.openai.com/v1/responses";
const maximumCostMicrounits = 5_000_000;
const fail = (): never => {
  throw new DocumentDraftError(
    503,
    "A redação não tem resultado confirmado. Consulte o mesmo pedido antes de tentar novamente."
  );
};
type Input = Parameters<DocumentAuthoringModel["complete"]>[0];
function readOutput(raw: unknown): unknown {
  if (
    !raw ||
    typeof raw !== "object" ||
    !("status" in raw) ||
    raw.status !== "completed" ||
    !("output" in raw) ||
    !Array.isArray(raw.output)
  )
    return fail();
  const texts: string[] = [];
  for (const item of raw.output) {
    if (item?.type === "reasoning") continue;
    if (item?.type !== "message" || item.role !== "assistant" || !Array.isArray(item.content))
      return fail();
    for (const part of item.content) {
      if (part?.type !== "output_text" || typeof part.text !== "string") return fail();
      texts.push(part.text);
    }
  }
  const text = texts.join("");
  if (!text || Buffer.byteLength(text) > authoringLimits.planBytes) return fail();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fail();
  }
}

/** OpenAI only, scoped synthetic admission, shared durable BRL ledger, no retry. */
export function createHostedAuthoringModel(options: {
  environment: NodeJS.ProcessEnv;
  parent: PersistentExecutionConfiguration | undefined;
  pool: Pick<Pool, "connect">;
  resolveScope: (scope: Input["scope"]) => Promise<AuthorizedCondominiumContext>;
  store?: OperationBudgetStore;
  now?: () => number;
  fetch?: typeof globalThis.fetch;
}): DocumentAuthoringModel | undefined {
  const now = options.now ?? Date.now;
  const config = hostedAuthoringConfiguration(options.environment, options.parent, now);
  if (!config) return undefined;
  const { policy, revision } = config;
  const parent = options.parent!;
  const apiKey = options.environment.OPENAI_API_KEY!.trim();
  const fetcher = options.fetch ?? globalThis.fetch;
  const parentAuthorize = createPersistentBudgetAuthorizer({
    pool: options.pool,
    configuration: parent,
    now
  });
  const store = options.store ?? createPostgresOperationBudgetStore(options.pool);
  return Object.freeze({
    enabled: true,
    key: `openai-hosted:${policy.model}:document-authoring-v1:${revision}`,
    async complete(raw: Input): Promise<unknown> {
      const input = {
        ...raw,
        scope: structuredClone(raw.scope),
        data: structuredClone(raw.data),
        signal: AbortSignal.any([raw.signal, AbortSignal.timeout(30000)])
      };
      const sourceHash = input.data.sourceHash;
      if (
        !["write", "review"].includes(input.phase) ||
        !/^[a-f0-9]{64}$/u.test(input.operationId) ||
        typeof sourceHash !== "string" ||
        !Array.isArray(input.data.sources) ||
        authoringHash(input.data.sources) !== sourceHash ||
        !policy.scopes.some(
          (s) =>
            s.userId === input.scope.userId &&
            s.condominiumId === input.scope.condominiumId &&
            s.chatId === input.scope.chatId &&
            s.sourceHash === sourceHash
        )
      )
        return fail();
      const body = {
        model: policy.model,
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
      try {
        input.signal.throwIfAborted();
        const current = await options.resolveScope(input.scope);
        const matches = (value: AuthorizedCondominiumContext) =>
          value.userId === input.scope.userId &&
          value.condominiumId === input.scope.condominiumId &&
          value.permissions.includes("document:read") &&
          value.permissions.includes("document:upload") &&
          value.membershipRevision === current.membershipRevision;
        if (!matches(current)) return fail();
        // Stable logical identity excludes payload and policy: changes must conflict, never reset.
        const id = budgetDigest([
          "hosted-authoring-v1",
          input.scope,
          input.operationId,
          input.phase
        ]).slice(0, 32);
        const runner = createBudgetedOperationRunner({
          store: {
            mutate: async (...args) => {
              const result = await store.mutate(...args);
              if (result.receipt.currency !== "BRL") return fail();
              return result;
            }
          },
          authorize: async (request) => {
            input.signal.throwIfAborted();
            return (
              Number.isFinite(now()) &&
              now() < Date.parse(policy.expiresAt) &&
              matches(await options.resolveScope(input.scope)) &&
              (await parentAuthorize(request))
            );
          }
        });
        return await runner.execute(
          {
            scope: {
              kind: "tenant",
              userId: current.userId,
              condominiumId: current.condominiumId,
              membershipRevision: current.membershipRevision
            },
            operationId: `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`,
            kind: input.phase === "write" ? "document_write" : "document_review",
            payloadHash: budgetDigest([revision, input.scope, payload]),
            policyRevision: parent.revision,
            maximumCostMicrounits
          },
          async () => {
            input.signal.throwIfAborted();
            const response = await fetcher(endpoint, {
              method: "POST",
              redirect: "error",
              headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
              body: payload,
              signal: input.signal
            });
            if (!response.ok) return fail();
            // Bound response bytes even when the upstream omits Content-Length.
            if (!response.body) return fail();
            const reader = response.body.getReader();
            const chunks: Uint8Array[] = [];
            let size = 0;
            try {
              for (;;) {
                const part = await reader.read();
                if (part.done) break;
                size += part.value.byteLength;
                if (size > 256000) {
                  await reader.cancel();
                  return fail();
                }
                chunks.push(part.value);
              }
            } finally {
              reader.releaseLock();
            }
            input.signal.throwIfAborted();
            const value = readOutput(
              JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)))
            );
            return {
              value,
              outputHash: budgetDigest(value),
              actualCostMicrounits: maximumCostMicrounits
            };
          }
        );
      } catch {
        return fail();
      }
    }
  });
}
