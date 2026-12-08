import type { ApiOperation } from "../../apps/api/app/operation-control.js";
import { budgetDigest } from "../../apps/api/security/operation-budget.js";
import type { PersistentExecutionPolicy } from "../../apps/api/security/persistent-execution.js";
import {
  observedPolicyRevision,
  type ObservedConsumptionPolicy
} from "../../apps/api/security/observed-consumption-state.js";
import {
  observedApiExecutionConfiguration,
  observedExecutionBindingRevision,
  type ObservedApiRuntimeInput
} from "../../apps/api/security/observed-execution.js";

// Fictitious identities and quotes. Never read operator configuration or call a provider.
export const observedFixtureUser = "11111111-1111-4111-8111-111111111111";
export const observedFixtureCondominium = "22222222-2222-4222-8222-222222222222";
export const observedFixtureNow = Date.parse("2026-12-07T12:00:00.000Z");
export function observedExecutionFixture(now = observedFixtureNow) {
  const execution: PersistentExecutionPolicy = {
    version: 1,
    approvalReference: "synthetic-binding-execution",
    dataPolicyRevision: "synthetic-binding-fixture",
    expiresAt: new Date(now + 600_000).toISOString(),
    currency: "USD",
    allowedUserIds: [observedFixtureUser],
    provider: "openai",
    answerModel: "gpt-6.1-sol",
    maximumCostMicrounits: { setup: 10, question: 20, upload: 0 }
  };
  const definition: Omit<ObservedConsumptionPolicy, "revision"> = {
    version: 3,
    namespace: "real-usd",
    monetaryMode: "observe",
    currency: "USD",
    enabled: true,
    approvalReference: "synthetic-binding-consumption",
    dataPolicyRevision: execution.dataPolicyRevision,
    startsAt: new Date(now - 60_000).toISOString(),
    expiresAt: execution.expiresAt,
    allowedUserIds: [...execution.allowedUserIds],
    scopeDailyOperations: 20,
    globalDailyOperations: 40,
    scopeConcurrent: 2,
    globalConcurrent: 4
  };
  const consumption = { ...definition, revision: observedPolicyRevision(definition) };
  const binding = {
    version: 1 as const,
    namespace: "real-usd" as const,
    approvalReference: "synthetic-binding-only",
    executionPolicyRevision: budgetDigest(execution),
    consumptionPolicyRevision: consumption.revision
  };
  const input: ObservedApiRuntimeInput = {
    binding: { ...binding, revision: observedExecutionBindingRevision(binding) },
    consumptionPolicy: consumption
  };
  const environment: NodeJS.ProcessEnv = {
    ALVITRA_PERSISTENT_EXECUTION_POLICY: JSON.stringify(execution),
    OPENAI_API_KEY: "synthetic-not-a-key",
    OPENAI_ANSWER_ROUTING: "single"
  };
  const operation: ApiOperation = {
    scope: {
      kind: "tenant",
      userId: observedFixtureUser,
      condominiumId: observedFixtureCondominium,
      membershipRevision: "synthetic-binding-membership"
    },
    kind: "question",
    requestKey: "synthetic-binding-request",
    payload: { question: "FICTICIO. Pergunta sem dados pessoais." },
    revalidate: async () => true
  };
  return {
    environment,
    execution,
    input,
    operation,
    configuration: observedApiExecutionConfiguration(environment, input, () => now)!
  };
}
