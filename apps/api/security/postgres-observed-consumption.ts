import type { Pool } from "pg";
import { createPostgresObservedHostedCallLedger } from "../documents/postgres-observed-hosted-call-ledger.js";
import type { HostedCallKey } from "../documents/hosted-call-ledger.js";
import { budgetDigest, serializeBudgetValue, OperationBudgetError } from "./operation-budget.js";
import { createPostgresObservedOperationBudgetStore } from "./postgres-observed-operation-budget-store.js";
import {
  validateObservedConsumptionPolicy,
  type ObservedConsumptionPolicy
} from "./observed-consumption-state.js";
import type { ObservedConsumptionPorts } from "./observed-consumption.js";

/** Explicit ports only. Does not load env, create pools, migrate, enable or select production startup. */
export function createPostgresObservedConsumption(options: {
  policy: ObservedConsumptionPolicy;
  operationPool: Pick<Pool, "connect">;
  hostedPool: Pick<Pool, "connect">;
  role?: "app_runtime" | "app_worker";
  authorizeHostedCall?: (key: HostedCallKey) => Promise<boolean>;
}): ObservedConsumptionPorts {
  validateObservedConsumptionPolicy(options.policy);
  const policy = structuredClone(options.policy);
  const role = options.role ?? "app_runtime";
  if (role !== "app_runtime" && role !== "app_worker") throw new OperationBudgetError("denied");
  return {
    namespace: "real-usd",
    currency: "USD",
    monetaryMode: "observe",
    operationStore: createPostgresObservedOperationBudgetStore(options.operationPool, role),
    callLedger: createPostgresObservedHostedCallLedger({
      pool: options.hostedPool,
      policy,
      ...(options.authorizeHostedCall === undefined
        ? {}
        : { authorize: options.authorizeHostedCall })
    }),
    async isCurrent(current) {
      if (budgetDigest(current) !== budgetDigest(policy)) return false;
      let client;
      try {
        client = await options.operationPool.connect();
        await client.query("BEGIN");
        await client.query(
          role === "app_runtime" ? "SET LOCAL ROLE app_runtime" : "SET LOCAL ROLE app_worker"
        );
        await client.query("SET LOCAL statement_timeout = '5s'");
        const result = await client.query<{ current: boolean }>(
          "SELECT app.observed_consumption_matches($1) AS current",
          [serializeBudgetValue(policy)]
        );
        await client.query("COMMIT");
        return result.rows.length === 1 && result.rows[0]?.current === true;
      } catch {
        await client?.query("ROLLBACK").catch(() => undefined);
        return false;
      } finally {
        client?.release();
      }
    }
  };
}
