import {
  observedExecutionFixture,
  observedFixtureNow,
  observedFixtureUser
} from "./observed-execution.js";
import { budgetDigest } from "../../apps/api/security/operation-budget.js";
import { observedPolicyRevision } from "../../apps/api/security/observed-consumption-state.js";
import { observedExecutionBindingRevision } from "../../apps/api/security/observed-execution.js";
import {
  realPilotConfiguration,
  realPilotCapabilitiesRevision,
  type RealPilotCapabilities
} from "../../apps/api/security/real-pilot-configuration.js";
export const realFixtureB = "33333333-3333-4333-8333-333333333333";
export const realFixtureAdmin = "99999999-9999-4999-8999-999999999999";
export function realPilotFixture(now = observedFixtureNow) {
  const f = observedExecutionFixture(now);
  const execution = { ...f.execution, allowedUserIds: [observedFixtureUser, realFixtureB] };
  const { revision: _consumption, ...consumptionDefinition } = f.input.consumptionPolicy;
  void _consumption;
  consumptionDefinition.allowedUserIds = execution.allowedUserIds;
  const consumptionPolicy = {
    ...consumptionDefinition,
    revision: observedPolicyRevision(consumptionDefinition)
  };
  const { revision: _binding, ...bindingDefinition } = f.input.binding;
  void _binding;
  bindingDefinition.executionPolicyRevision = budgetDigest(execution);
  bindingDefinition.consumptionPolicyRevision = consumptionPolicy.revision;
  const input = {
    binding: {
      ...bindingDefinition,
      revision: observedExecutionBindingRevision(bindingDefinition)
    },
    consumptionPolicy
  };
  const definition: Omit<RealPilotCapabilities, "revision"> = {
    version: 1,
    approvalReference: "synthetic-real-composition",
    executionPolicyRevision: bindingDefinition.executionPolicyRevision,
    consumptionPolicyRevision: consumptionPolicy.revision,
    dataPolicyRevision: consumptionPolicy.dataPolicyRevision,
    startsAt: consumptionPolicy.startsAt,
    expiresAt: consumptionPolicy.expiresAt,
    allowedUserIds: execution.allowedUserIds,
    supportRecipientIds: [realFixtureAdmin],
    ocr: {
      model: "gpt-5.6-luna",
      maximumPages: 10,
      maximumInputBytes: 25 * 1024 * 1024,
      maximumOutputTokens: 4000,
      maximumCostMicrounits: 30,
      estimateReference: "synthetic-ocr-quote"
    },
    authoring: {
      model: execution.answerModel,
      writeMaximumCostMicrounits: 40,
      reviewMaximumCostMicrounits: 50,
      estimateReference: "synthetic-authoring-quote"
    }
  };
  const capabilities = { ...definition, revision: realPilotCapabilitiesRevision(definition) };
  const environment = {
    ...f.environment,
    ALVITRA_PERSISTENT_EXECUTION_POLICY: JSON.stringify(execution)
  };
  return {
    ...f,
    environment,
    execution,
    input,
    capabilities,
    configuration: realPilotConfiguration(environment, input, capabilities, () => now),
    file: { version: 1, executionPolicy: execution, observedExecution: input, capabilities }
  };
}
