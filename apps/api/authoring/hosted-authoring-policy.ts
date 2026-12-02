import type { PersistentExecutionConfiguration } from "../security/persistent-execution.js";
import { budgetDigest } from "../security/operation-budget.js";
export type HostedAuthoringScope = Readonly<{
  userId: string;
  condominiumId: string;
  chatId: string;
  sourceHash: string;
}>;
export type HostedAuthoringPolicy = Readonly<{
  version: 1;
  approvalReference: string;
  dataPolicyRevision: "synthetic-only";
  operationPolicyRevision: string;
  expiresAt: string;
  currency: "BRL";
  model: string;
  scopes: readonly HostedAuthoringScope[];
}>;
export type HostedAuthoringConfiguration = Readonly<{
  policy: HostedAuthoringPolicy;
  revision: string;
}>;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const digest = /^[a-f0-9]{64}$/u;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));
const invalid = () => new Error("Configuração da redação hospedada inválida.");

/** Configuration is operator-owned; no request can change scopes, dates or prices. */
export function hostedAuthoringConfiguration(
  environment: NodeJS.ProcessEnv,
  parent: PersistentExecutionConfiguration | undefined,
  now: () => number = Date.now
): HostedAuthoringConfiguration | undefined {
  const raw = environment.ALVITRA_HOSTED_AUTHORING_POLICY;
  if (raw === undefined) return undefined;
  try {
    if (
      raw.length > 32768 ||
      !parent ||
      parent.policy.version !== 1 ||
      parent.policy.provider !== "openai" ||
      parent.policy.currency !== "BRL" ||
      parent.policy.dataPolicyRevision !== "synthetic-only" ||
      environment.DEMO_MODE?.trim().toLowerCase() === "true" ||
      environment.CODEX_ANSWER_ENABLED?.trim().toLowerCase() === "true" ||
      environment.GEMINI_ENABLED?.trim().toLowerCase() === "true" ||
      !environment.OPENAI_API_KEY?.trim()
    )
      throw invalid();
    const v: unknown = JSON.parse(raw);
    if (
      !object(v) ||
      !exact(v, [
        "version",
        "approvalReference",
        "dataPolicyRevision",
        "operationPolicyRevision",
        "expiresAt",
        "currency",
        "model",
        "scopes"
      ]) ||
      v.version !== 1 ||
      v.dataPolicyRevision !== "synthetic-only" ||
      v.currency !== "BRL" ||
      typeof v.approvalReference !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/u.test(v.approvalReference) ||
      v.operationPolicyRevision !== parent.revision ||
      v.model !== parent.policy.answerModel ||
      typeof v.expiresAt !== "string" ||
      new Date(v.expiresAt).toISOString() !== v.expiresAt ||
      !Number.isFinite(now()) ||
      Date.parse(v.expiresAt) <= now() ||
      Date.parse(v.expiresAt) > Date.parse(parent.policy.expiresAt) ||
      !Array.isArray(v.scopes) ||
      v.scopes.length < 1 ||
      v.scopes.length > 16
    )
      throw invalid();
    for (const s of v.scopes) {
      if (
        !object(s) ||
        !exact(s, ["userId", "condominiumId", "chatId", "sourceHash"]) ||
        ![s.userId, s.condominiumId, s.chatId].every(
          (x) => typeof x === "string" && uuid.test(x)
        ) ||
        !parent.policy.allowedUserIds.includes(String(s.userId)) ||
        typeof s.sourceHash !== "string" ||
        !digest.test(s.sourceHash)
      )
        throw invalid();
    }
    const scopes = v.scopes as HostedAuthoringScope[];
    if (new Set(scopes.map((s) => budgetDigest(s))).size !== scopes.length) throw invalid();
    const policy = Object.freeze({
      ...v,
      scopes: Object.freeze(scopes.map((s) => Object.freeze({ ...s })))
    }) as HostedAuthoringPolicy;
    return Object.freeze({ policy, revision: budgetDigest(policy) });
  } catch {
    throw invalid();
  }
}
