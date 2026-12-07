import type { Pool } from "pg";
import {
  createApiOperationControl,
  deniedApiOperationControl,
  type ApiOperation,
  type ApiOperationControl
} from "../app/operation-control.js";
import {
  budgetDigest,
  serializeBudgetValue,
  snapshotBudgetRequest,
  OperationBudgetError,
  type BudgetRequest,
  type OperationBudgetStore
} from "./operation-budget.js";
import {
  persistentExecutionConfiguration,
  type PersistentExecutionConfiguration
} from "./persistent-execution.js";
import {
  observedPolicyIsCurrent,
  validateObservedConsumptionPolicy,
  type ObservedConsumptionPolicy
} from "./observed-consumption-state.js";
import { createPostgresObservedOperationBudgetStore } from "./postgres-observed-operation-budget-store.js";

export type ObservedExecutionBinding = Readonly<{
  version: 1;
  namespace: "real-usd";
  approvalReference: string;
  executionPolicyRevision: string;
  consumptionPolicyRevision: string;
  revision: string;
}>;
export type ObservedApiRuntimeInput = Readonly<{
  binding: ObservedExecutionBinding;
  consumptionPolicy: ObservedConsumptionPolicy;
}>;
export type ObservedApiExecutionConfiguration = Readonly<{
  execution: PersistentExecutionConfiguration;
  consumption: ObservedConsumptionPolicy;
  binding: ObservedExecutionBinding;
}>;
const configurations = new WeakSet<object>();
const invalid = () => new Error("Configuração de execução observada inválida.");
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const exact = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
export const observedExecutionBindingRevision = (
  definition: Omit<ObservedExecutionBinding, "revision">
) => budgetDigest(definition);

/** Private injection only. No env flag, pool, migration, default price or provider dispatch. */
export function observedApiExecutionConfiguration(
  environment: NodeJS.ProcessEnv,
  input: ObservedApiRuntimeInput | undefined,
  now: () => number = Date.now
): ObservedApiExecutionConfiguration | undefined {
  if (input === undefined) return undefined;
  try {
    if (!object(input) || !exact(input, ["binding", "consumptionPolicy"])) throw invalid();
    const execution = persistentExecutionConfiguration(environment);
    if (!execution) throw invalid();
    const consumption = structuredClone(input.consumptionPolicy);
    validateObservedConsumptionPolicy(consumption);
    const binding = structuredClone(input.binding);
    if (
      !object(binding) ||
      !exact(binding, [
        "version",
        "namespace",
        "approvalReference",
        "executionPolicyRevision",
        "consumptionPolicyRevision",
        "revision"
      ]) ||
      binding.version !== 1 ||
      binding.namespace !== "real-usd" ||
      typeof binding.approvalReference !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/u.test(binding.approvalReference) ||
      binding.executionPolicyRevision !== execution.revision ||
      binding.consumptionPolicyRevision !== consumption.revision ||
      binding.revision !==
        observedExecutionBindingRevision({
          version: binding.version,
          namespace: binding.namespace,
          approvalReference: binding.approvalReference,
          executionPolicyRevision: binding.executionPolicyRevision,
          consumptionPolicyRevision: binding.consumptionPolicyRevision
        }) ||
      execution.policy.provider !== "openai" ||
      execution.policy.currency !== "USD" ||
      execution.policy.dataPolicyRevision === "synthetic-only" ||
      execution.policy.dataPolicyRevision !== consumption.dataPolicyRevision ||
      execution.policy.expiresAt !== consumption.expiresAt ||
      serializeBudgetValue(execution.policy.allowedUserIds) !==
        serializeBudgetValue(consumption.allowedUserIds) ||
      !observedPolicyIsCurrent(consumption, now()) ||
      environment.ALVITRA_HOSTED_DOCUMENT_POLICY !== undefined ||
      environment.ALVITRA_HOSTED_AUTHORING_POLICY !== undefined
    )
      throw invalid();
    const configuration = Object.freeze({
      execution,
      consumption: Object.freeze({
        ...consumption,
        allowedUserIds: Object.freeze([...consumption.allowedUserIds])
      }),
      binding: Object.freeze(binding)
    });
    configurations.add(configuration);
    return configuration;
  } catch {
    throw invalid();
  }
}

const assertConfiguration = (configuration: ObservedApiExecutionConfiguration) => {
  if (!configurations.has(configuration)) throw invalid();
};
const values = (configuration: ObservedApiExecutionConfiguration) => [
  serializeBudgetValue(configuration.binding),
  serializeBudgetValue(configuration.execution.policy),
  serializeBudgetValue(configuration.consumption)
];

export function createObservedExecutionAuthorizer(options: {
  pool: Pick<Pool, "connect">;
  configuration: ObservedApiExecutionConfiguration;
  now?: () => number;
}) {
  const { configuration } = options;
  assertConfiguration(configuration);
  const { consumption, execution } = configuration;
  const now = options.now ?? Date.now;
  return async (raw: BudgetRequest): Promise<boolean> => {
    let request: BudgetRequest;
    try {
      request = snapshotBudgetRequest(raw);
    } catch {
      return false;
    }
    if (
      !observedPolicyIsCurrent(consumption, now()) ||
      request.policyRevision !== consumption.revision ||
      !["setup", "question", "upload"].includes(request.kind) ||
      !consumption.allowedUserIds.includes(request.scope.userId) ||
      request.maximumCostMicrounits !==
        execution.policy.maximumCostMicrounits[request.kind as ApiOperation["kind"]] ||
      (request.scope.kind === "account" && request.kind !== "setup")
    )
      return false;
    let client;
    let broken = false;
    try {
      client = await options.pool.connect();
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL ROLE app_runtime");
      await client.query("SET LOCAL statement_timeout = '5s'");
      await client.query(
        "SELECT set_config('app.user_id',$1,true), set_config('app.condominium_id',$2,true)",
        [request.scope.userId, request.scope.kind === "tenant" ? request.scope.condominiumId : ""]
      );
      const result = await client.query<{ allowed: boolean }>(
        "SELECT app.observed_execution_request_is_current($1,$2,$3,$4) AS allowed",
        [...values(configuration), serializeBudgetValue(request)]
      );
      await client.query("COMMIT");
      return (
        result.rows.length === 1 &&
        result.rows[0]?.allowed === true &&
        observedPolicyIsCurrent(consumption, now())
      );
    } catch {
      await client?.query("ROLLBACK").catch(() => {
        broken = true;
      });
      return false;
    } finally {
      client?.release(broken ? true : undefined);
    }
  };
}

/** Default stays denied. The 052 store preserves logical IDs and both namespace fences. */
export function createObservedApiOperationControl(options: {
  pool: Pick<Pool, "connect">;
  configuration?: ObservedApiExecutionConfiguration;
  store?: OperationBudgetStore;
  now?: () => number;
}): ApiOperationControl {
  const configuration = options.configuration;
  if (!configuration) return deniedApiOperationControl;
  assertConfiguration(configuration);
  const authorize = createObservedExecutionAuthorizer({ ...options, configuration });
  const store = options.store ?? createPostgresObservedOperationBudgetStore(options.pool);
  const now = options.now ?? Date.now;
  const currentContext = async (revalidate: ApiOperation["revalidate"]) =>
    (await revalidate()) && observedPolicyIsCurrent(configuration.consumption, now());
  // Keep the legacy control unchanged. Each observed execution owns its route callback;
  // SQL admission is an await boundary and cannot carry an older session approval forward.
  const controlFor = (revalidate?: ApiOperation["revalidate"]) =>
    createApiOperationControl({
      store,
      policyRevision: configuration.consumption.revision,
      maximumCostMicrounits: configuration.execution.policy.maximumCostMicrounits,
      authorize:
        revalidate === undefined
          ? authorize
          : async (candidate) => (await authorize(candidate)) && (await currentContext(revalidate))
    });
  const control = controlFor();
  return Object.freeze({
    ...control,
    async authorizeReplay(proof: BudgetRequest, revalidate: ApiOperation["revalidate"]) {
      try {
        return (
          (await control.authorizeReplay!(proof, revalidate)) && (await currentContext(revalidate))
        );
      } catch {
        return false;
      }
    },
    async execute<T>(input: ApiOperation, operation: () => Promise<T>): Promise<T> {
      const proof = control.replayProof!(input);
      return controlFor(input.revalidate).execute(input, async () => {
        // Claim is an await boundary. Never send with only the pre-claim approval.
        if (
          !(await input.revalidate()) ||
          !(await authorize(proof)) ||
          !(await currentContext(input.revalidate))
        )
          throw new OperationBudgetError("denied");
        return operation();
      });
    }
  });
}

/** Read-only preflight. Empty prepared tables, mismatched snapshots or weak ACL/RLS deny. */
export async function assertObservedExecutionReady(
  pool: Pick<Pool, "connect">,
  configuration: ObservedApiExecutionConfiguration,
  now: () => number = Date.now
): Promise<void> {
  assertConfiguration(configuration);
  let client;
  let broken = false;
  try {
    if (!observedPolicyIsCurrent(configuration.consumption, now())) throw invalid();
    client = await pool.connect();
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL ROLE app_runtime");
    await client.query("SET LOCAL statement_timeout = '5s'");
    const schema = await client.query<{ ready: boolean }>(`
      SELECT
        (SELECT count(*) = 4 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='app' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity
            AND c.relname IN ('observed_consumption_policy','observed_operation_receipts',
              'operation_consumption_identities','observed_execution_bindings')
            AND NOT has_table_privilege('app_runtime',c.oid,'SELECT,INSERT,UPDATE,DELETE'))
        AND to_regprocedure('app.observed_execution_binding_matches(text,text,text)') IS NOT NULL
        AND to_regprocedure('app.observed_execution_request_is_current(text,text,text,text)') IS NOT NULL
        AND to_regprocedure('app.mutate_observed_operation_budget(text,text,text,text,bigint)') IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace,
            LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
          WHERE n.nspname='app' AND p.proname IN
            ('observed_execution_binding_matches','observed_execution_request_is_current')
            AND (NOT p.prosecdef OR (a.grantee=0 AND a.privilege_type='EXECUTE'))
        ) AS ready
    `);
    if (schema.rows.length !== 1 || schema.rows[0]?.ready !== true) throw invalid();
    const current = await client.query<{ current: boolean }>(
      "SELECT app.observed_execution_binding_matches($1,$2,$3) AS current",
      values(configuration)
    );
    if (current.rows.length !== 1 || current.rows[0]?.current !== true) throw invalid();
    await client.query("COMMIT");
    if (!observedPolicyIsCurrent(configuration.consumption, now())) throw invalid();
  } catch {
    await client?.query("ROLLBACK").catch(() => {
      broken = true;
    });
    throw new Error("O banco não atende à execução observada vinculada.");
  } finally {
    client?.release(broken ? true : undefined);
  }
}
