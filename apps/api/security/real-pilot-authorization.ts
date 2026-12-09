import type { Pool } from "pg";
import type { ApiOperationControl, ApiOperation } from "../app/operation-control.js";
import { createObservedApiOperationControl } from "./observed-execution.js";
import { observedPolicyIsCurrent } from "./observed-consumption-state.js";
import {
  serializeBudgetValue,
  type BudgetRequest,
  type OperationBudgetStore
} from "./operation-budget.js";
import {
  assertRealPilotConfiguration,
  type RealPilotConfiguration
} from "./real-pilot-configuration.js";

export type RealPilotRequestContext =
  | Readonly<{
      kind: "authoring";
      chatId: string;
      sourceHash: string;
      documentVersionIds: readonly string[];
    }>
  | Readonly<{
      kind: "document";
      jobId: string;
      attemptCount: number;
      documentVersionId: string;
      contentSha256: string;
      mediaType: string;
      sizeBytes: number;
    }>;

/** Every admission compares the immutable complete proposal, not only a local hash. */
export function createRealPilotAuthorization(options: {
  pool: Pick<Pool, "connect">;
  configuration: RealPilotConfiguration;
  role?: "app_runtime" | "app_worker";
  now?: () => number;
}) {
  assertRealPilotConfiguration(options.configuration);
  const { observed, capabilities } = options.configuration;
  const now = options.now ?? Date.now;
  const values = () => [
    serializeBudgetValue(observed.binding),
    serializeBudgetValue(observed.execution.policy),
    serializeBudgetValue(observed.consumption),
    serializeBudgetValue(capabilities)
  ];
  const currentWindow = () => observedPolicyIsCurrent(observed.consumption, now());
  async function query(
    request?: BudgetRequest,
    context?: RealPilotRequestContext
  ): Promise<boolean> {
    if (!currentWindow()) return false;
    let client;
    let broken = false;
    try {
      client = await options.pool.connect();
      await client.query("BEGIN READ ONLY");
      await client.query(
        options.role === "app_worker" ? "SET LOCAL ROLE app_worker" : "SET LOCAL ROLE app_runtime"
      );
      await client.query("SET LOCAL statement_timeout = '5s'");
      if (request)
        await client.query(
          "SELECT set_config('app.user_id',$1,true),set_config('app.condominium_id',$2,true)",
          [request.scope.userId, request.scope.kind === "tenant" ? request.scope.condominiumId : ""]
        );
      const result = await client.query<{ allowed: boolean }>(
        request
          ? "SELECT app.real_pilot_request_is_current($1,$2,$3,$4,$5,$6) AS allowed"
          : "SELECT app.real_pilot_capabilities_match($1,$2,$3,$4) AS allowed",
        request
          ? [...values(), serializeBudgetValue(request), serializeBudgetValue(context)]
          : values()
      );
      await client.query("COMMIT");
      return result.rows.length === 1 && result.rows[0]?.allowed === true && currentWindow();
    } catch {
      await client?.query("ROLLBACK").catch(() => {
        broken = true;
      });
      return false;
    } finally {
      client?.release(broken ? true : undefined);
    }
  }
  return {
    current: () => query(),
    authorize: (request: BudgetRequest, context: RealPilotRequestContext) =>
      query(structuredClone(request), structuredClone(context))
  };
}

export function createRealPilotApiOperationControl(options: {
  pool: Pick<Pool, "connect">;
  configuration: RealPilotConfiguration;
  store?: OperationBudgetStore;
  now?: () => number;
}): ApiOperationControl {
  const real = createRealPilotAuthorization(options);
  const control = createObservedApiOperationControl({
    ...options,
    configuration: options.configuration.observed
  });
  const validate = (original: ApiOperation["revalidate"]) => async () => {
    if (!(await original()) || !(await real.current())) return false;
    return (
      (await original()) &&
      observedPolicyIsCurrent(
        options.configuration.observed.consumption,
        (options.now ?? Date.now)()
      )
    );
  };
  return {
    ...control,
    authorizeReplay: (proof, revalidate) => control.authorizeReplay!(proof, validate(revalidate)),
    execute: (input, operation) =>
      control.execute({ ...input, revalidate: validate(input.revalidate) }, operation)
  };
}

export async function assertRealPilotReady(
  options: Parameters<typeof createRealPilotAuthorization>[0]
): Promise<void> {
  if (!(await createRealPilotAuthorization(options).current()))
    throw new Error("O destino não comprova a revisão completa do piloto real.");
}
