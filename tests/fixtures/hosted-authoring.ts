import { vi } from "vitest";
import type { Pool } from "pg";
import {
  createUserId,
  type AuthorizedCondominiumContext
} from "../../apps/api/identity/authorized-condominium-context.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import type { PersistentExecutionConfiguration } from "../../apps/api/security/persistent-execution.js";
import {
  mutateBudgetLedger,
  type BudgetLedger,
  type OperationBudgetStore
} from "../../apps/api/security/operation-budget.js";
import { authoringHash } from "../../apps/api/authoring/document-authoring-contract.js";
import type { DocumentAuthoringSource } from "../../apps/shared/document-proposal.js";
import type { DocumentAuthoringModel } from "../../apps/api/authoring/document-authoring.js";
export const authoringNow = Date.parse("2026-12-02T12:00:00.000Z");
export const authoringContext: AuthorizedCondominiumContext = {
  userId: createUserId("00000000-0000-4000-8000-000000000001"),
  condominiumId: createCondominiumId("10000000-0000-4000-8000-000000000001"),
  roleKey: "manager",
  membershipRevision: "synthetic-v1",
  permissions: ["document:read", "document:upload"]
};
export const authoringScope = {
  kind: "chat" as const,
  userId: authoringContext.userId,
  condominiumId: authoringContext.condominiumId,
  chatId: "20000000-0000-4000-8000-000000000001"
};
export const authoringSources: DocumentAuthoringSource[] = [
  {
    id: "user-report",
    kind: "user_report",
    title: "Relato declarado pelo síndico; sujeito à conferência",
    text: "FICTÍCIO. O síndico relata umidade no corredor. A causa não foi apurada."
  }
];
export const authoringParent: PersistentExecutionConfiguration = {
  revision: "a".repeat(64),
  policy: {
    version: 1,
    approvalReference: "synthetic-unit",
    dataPolicyRevision: "synthetic-only",
    expiresAt: "2026-12-02T23:59:59.000Z",
    currency: "BRL",
    allowedUserIds: [authoringScope.userId],
    provider: "openai",
    answerModel: "gpt-6.1-sol",
    maximumCostMicrounits: { setup: 5_000_000, question: 5_000_000, upload: 0 }
  }
};
export const authoringPolicy = {
  version: 1,
  approvalReference: "synthetic-unit",
  dataPolicyRevision: "synthetic-only",
  operationPolicyRevision: authoringParent.revision,
  expiresAt: authoringParent.policy.expiresAt,
  currency: "BRL",
  model: "gpt-6.1-sol",
  scopes: [
    {
      userId: authoringScope.userId,
      condominiumId: authoringScope.condominiumId,
      chatId: authoringScope.chatId,
      sourceHash: authoringHash(authoringSources)
    }
  ]
};
export const authoringEnvironment = () => ({
  OPENAI_API_KEY: "synthetic-unit-key",
  ALVITRA_HOSTED_AUTHORING_POLICY: JSON.stringify(authoringPolicy)
});
export function hostedAuthoringHarness() {
  let time = authoringNow,
    allowed = true,
    revision = authoringContext.membershipRevision;
  const ledger: BudgetLedger = {
    policy: {
      enabled: true,
      revision: authoringParent.revision,
      currency: "BRL",
      scopeDailyCost: 100_000_000,
      globalDailyCost: 100_000_000,
      scopeDailyOperations: 1000,
      globalDailyOperations: 1000,
      scopeConcurrent: 1,
      globalConcurrent: 2
    },
    receipts: []
  };
  const store: OperationBudgetStore = {
    mutate: vi.fn(async (action, request, details = {}) =>
      mutateBudgetLedger(ledger, action, request, details, new Date(time))
    )
  };
  const query = vi.fn(async () => ({ rows: [{ allowed }] }));
  const release = vi.fn();
  const pool = { connect: vi.fn(async () => ({ query, release })) } as unknown as Pick<
    Pool,
    "connect"
  >;
  const resolveScope = vi.fn(
    async (scope: Parameters<DocumentAuthoringModel["complete"]>[0]["scope"]) => {
      if (
        !allowed ||
        scope.userId !== authoringContext.userId ||
        scope.condominiumId !== authoringContext.condominiumId
      )
        throw new Error("revoked");
      return { ...authoringContext, membershipRevision: revision };
    }
  );
  const fetch = vi.fn<typeof globalThis.fetch>(
    async () =>
      new Response(
        JSON.stringify({
          status: "completed",
          output: [
            {
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: JSON.stringify({ synthetic: "reply" }) }]
            }
          ]
        })
      )
  );
  return {
    options: {
      environment: authoringEnvironment(),
      parent: authoringParent,
      pool,
      store,
      resolveScope,
      fetch,
      now: () => time
    },
    ledger,
    store,
    query,
    fetch,
    resolveScope,
    revoke: () => {
      allowed = false;
    },
    changeRevision: () => {
      revision = "synthetic-v2";
    },
    setTime: (v: number) => {
      time = v;
    }
  };
}
