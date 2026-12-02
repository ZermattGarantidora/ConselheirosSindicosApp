import { expect, it } from "vitest";
import { hostedAuthoringConfiguration } from "../../apps/api/authoring/hosted-authoring-policy.js";
import {
  authoringEnvironment,
  authoringNow,
  authoringParent,
  authoringPolicy
} from "../fixtures/hosted-authoring.js";
it("AC-7361: ausência mantém geração desabilitada; configuração admitida é imutável", () => {
  expect(hostedAuthoringConfiguration({}, undefined)).toBeUndefined();
  const c = hostedAuthoringConfiguration(
    authoringEnvironment(),
    authoringParent,
    () => authoringNow
  )!;
  expect(c.policy.scopes).toEqual(authoringPolicy.scopes);
  expect(c.revision).toMatch(/^[a-f0-9]{64}$/u);
  expect(Object.isFrozen(c.policy.scopes[0])).toBe(true);
});
it.each([
  { extra: true },
  { version: 2 },
  { approvalReference: "" },
  { dataPolicyRevision: "real" },
  { currency: "USD" },
  { model: "gemini" },
  { operationPolicyRevision: "b".repeat(64) },
  { expiresAt: "bad" },
  { expiresAt: "2026-12-02T12:00:00.000Z" },
  { expiresAt: "2026-12-03T00:00:00.000Z" },
  { scopes: [] },
  { scopes: Array(17).fill(authoringPolicy.scopes[0]) },
  { scopes: [null] },
  { scopes: [{ ...authoringPolicy.scopes[0], extra: true }] },
  { scopes: [{ ...authoringPolicy.scopes[0], userId: "00000000-0000-4000-8000-000000000002" }] },
  { scopes: [{ ...authoringPolicy.scopes[0], chatId: "bad" }] },
  { scopes: [{ ...authoringPolicy.scopes[0], sourceHash: "bad" }] },
  { scopes: [authoringPolicy.scopes[0], authoringPolicy.scopes[0]] }
])("AC-7361: manifesto divergente falha fechado %j", (changes) => {
  expect(() =>
    hostedAuthoringConfiguration(
      {
        ...authoringEnvironment(),
        ALVITRA_HOSTED_AUTHORING_POLICY: JSON.stringify({ ...authoringPolicy, ...changes })
      },
      authoringParent,
      () => authoringNow
    )
  ).toThrow("Configuração");
});
it.each([
  { DEMO_MODE: "true" },
  { CODEX_ANSWER_ENABLED: "true" },
  { GEMINI_ENABLED: "true" },
  { OPENAI_API_KEY: "" },
  { ALVITRA_HOSTED_AUTHORING_POLICY: "{" },
  { ALVITRA_HOSTED_AUTHORING_POLICY: "x".repeat(32769) }
])("AC-7361: ambiente incompatível falha %j", (changes) => {
  expect(() =>
    hostedAuthoringConfiguration(
      { ...authoringEnvironment(), ...changes },
      authoringParent,
      () => authoringNow
    )
  ).toThrow();
});
it("AC-7361: pai ausente/real/USD/outro provedor e relógio inválido são negados", () => {
  for (const parent of [
    undefined,
    { ...authoringParent, policy: { ...authoringParent.policy, dataPolicyRevision: "real" } },
    { ...authoringParent, policy: { ...authoringParent.policy, currency: "USD" as const } },
    { ...authoringParent, policy: { ...authoringParent.policy, provider: "gemini" as const } }
  ])
    expect(() =>
      hostedAuthoringConfiguration(authoringEnvironment(), parent, () => authoringNow)
    ).toThrow();
  expect(() =>
    hostedAuthoringConfiguration(authoringEnvironment(), authoringParent, () => NaN)
  ).toThrow();
});
