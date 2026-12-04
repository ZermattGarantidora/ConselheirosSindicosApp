import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";
import {
  budgetDigest,
  publicBudgetReceipt,
  type BudgetMutation,
  type BudgetRequest,
  type StoredBudgetReceipt
} from "../../apps/api/security/operation-budget.js";
import {
  observedPolicyRevision,
  type ObservedConsumptionPolicy
} from "../../apps/api/security/observed-consumption-state.js";
import { createPostgresObservedConsumption } from "../../apps/api/security/postgres-observed-consumption.js";
import { createPostgresObservedOperationBudgetStore } from "../../apps/api/security/postgres-observed-operation-budget-store.js";
import { createPostgresObservedHostedCallLedger } from "../../apps/api/documents/postgres-observed-hosted-call-ledger.js";
import type {
  HostedCallLedgerState,
  HostedCallRecord
} from "../../apps/api/documents/hosted-call-ledger.js";

const userId = "00000000-0000-4000-8000-000000000001",
  condominiumId = "10000000-0000-4000-8000-000000000001";
const definition = {
  version: 3 as const,
  namespace: "real-usd" as const,
  monetaryMode: "observe" as const,
  currency: "USD" as const,
  enabled: true,
  approvalReference: "synthetic-only-fixture",
  dataPolicyRevision: "synthetic-observe-fixture",
  startsAt: "2026-12-03T00:00:00.000Z",
  expiresAt: "2026-12-04T00:00:00.000Z",
  allowedUserIds: [userId],
  scopeDailyOperations: 20,
  globalDailyOperations: 40,
  scopeConcurrent: 4,
  globalConcurrent: 8
};
const policy: ObservedConsumptionPolicy = {
  ...definition,
  revision: observedPolicyRevision(definition)
};
const request = (): BudgetRequest => ({
  scope: { kind: "tenant", userId, condominiumId, membershipRevision: "synthetic-membership" },
  operationId: randomUUID(),
  kind: "question",
  payloadHash: budgetDigest("synthetic"),
  policyRevision: policy.revision,
  maximumCostMicrounits: 200_000_000
});
const key = () => ({
  condominiumId,
  requestHash: budgetDigest(randomUUID()),
  policyRevision: policy.revision,
  documentVersionIds: ["synthetic-version"]
});
const quote = {
  currency: "USD" as const,
  tariffVersion: "synthetic-tariff",
  maximumCostMicrounits: 200_000_000
};
const time = Date.parse("2026-12-03T12:00:00Z");
function receipt(item: BudgetRequest): StoredBudgetReceipt {
  return {
    request: item,
    currency: "USD",
    fingerprint: budgetDigest(item),
    state: "reserved",
    day: "2026-12-03",
    createdAt: "2026-12-03T12:00:00.000Z",
    updatedAt: "2026-12-03T12:00:00.000Z",
    actualCostMicrounits: null,
    outputHash: null,
    tokenHash: null
  };
}
function sqlMock(handler: (text: string, values: unknown[]) => unknown[] | Promise<unknown[]>) {
  const client = {
    query: vi.fn(async (text: string, values: unknown[] = []) => ({
      rows: await handler(text, values)
    })),
    release: vi.fn()
  };
  const connect = vi.fn(async () => client);
  return { client, connect, pool: { connect } as unknown as Pick<Pool, "connect"> };
}
function hostedMock() {
  let state: HostedCallLedgerState = { version: 1, lastSeenAt: 0, daily: [], calls: [] };
  let checkpoint = structuredClone(state);
  let current = true;
  let fail: string | undefined;
  const sql = sqlMock((text, values) => {
    if (fail && text.startsWith("INSERT INTO app.observed_hosted_call_records"))
      throw new Error(fail);
    if (text === "BEGIN") checkpoint = structuredClone(state);
    if (text === "ROLLBACK") state = checkpoint;
    if (text.includes("observed_consumption_matches")) return [{ current }];
    if (text.startsWith("SELECT last_seen_at")) return [{ last_seen_at: state.lastSeenAt }];
    if (text.startsWith("SELECT floor")) return [{ time }];
    if (text.startsWith("SELECT period::text")) return state.daily;
    if (text.startsWith("SELECT record")) return state.calls.map((record) => ({ record }));
    if (text.startsWith("INSERT INTO app.observed_hosted_call_daily")) {
      const row = {
        period: String(values[0]),
        committed: Number(values[1]),
        currency: "USD" as const
      };
      const previous = state.daily.findIndex((entry) => entry.period === row.period);
      if (previous < 0) state.daily.push(row);
      else state.daily[previous] = row;
    }
    if (text.startsWith("INSERT INTO app.observed_hosted_call_records")) {
      const row = JSON.parse(String(values[2])) as HostedCallRecord;
      const previous = state.calls.findIndex((entry) => entry.requestHash === row.requestHash);
      if (previous < 0) state.calls.push(row);
      else state.calls[previous] = row;
    }
    if (text.startsWith("UPDATE app.observed_hosted_call_control"))
      state.lastSeenAt = Number(values[0]);
    return [];
  });
  return {
    ...sql,
    snapshot: () => structuredClone(state),
    pause: () => {
      current = false;
    },
    setFailure: (message: string) => {
      fail = message;
    }
  };
}

describe("AC-7217/7221 - adapters PostgreSQL injetáveis (mocks, nenhum SQL executado)", () => {
  it("schema/política ausente nega, sem fallback nem seleção de startup", async () => {
    const sql = sqlMock(() => []);
    const ports = createPostgresObservedConsumption({
      policy,
      operationPool: sql.pool,
      hostedPool: sql.pool
    });
    expect(await ports.isCurrent(policy)).toBe(false);
    await expect(ports.callLedger.reserve(key(), quote)).rejects.toThrow();
    expect(sql.connect).toHaveBeenCalledTimes(1);
    expect(
      sql.client.query.mock.calls.some(([text]) =>
        text.includes("app.observed_consumption_matches")
      )
    ).toBe(true);
    expect(sql.client.release).toHaveBeenCalledOnce();
  });
  it("admissão compara o manifesto completo e usa somente retorno booleano", async () => {
    const sql = sqlMock((text) =>
      text.includes("observed_consumption_matches") ? [{ current: true }] : []
    );
    const ports = createPostgresObservedConsumption({
      policy,
      operationPool: sql.pool,
      hostedPool: sql.pool,
      role: "app_worker"
    });
    expect(await ports.isCurrent(policy)).toBe(true);
    expect(sql.client.query).toHaveBeenCalledWith("SET LOCAL ROLE app_worker");
    const checked = sql.client.query.mock.calls.find(([text]) =>
      text.includes("observed_consumption_matches")
    )!;
    expect(JSON.parse(String(checked[1]?.[0]))).toEqual(policy);
    expect(await ports.isCurrent({ ...policy, approvalReference: "different" })).toBe(false);
    expect(sql.connect).toHaveBeenCalledOnce();
  });
  it("falha de persistência retorna negativa e rollback sem imprimir mensagem/segredo", async () => {
    const sql = sqlMock((text) => {
      if (text.includes("observed_consumption_matches"))
        throw new Error("SYNTHETIC_PRIVATE_CONNECTION");
      return [];
    });
    const ports = createPostgresObservedConsumption({
      policy,
      operationPool: sql.pool,
      hostedPool: sql.pool
    });
    expect(await ports.isCurrent(policy)).toBe(false);
    expect(sql.client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(sql.client.release).toHaveBeenCalledOnce();
    expect(() =>
      createPostgresObservedConsumption({
        policy,
        operationPool: sql.pool,
        hostedPool: sql.pool,
        role: "app_ai_executor" as "app_runtime"
      })
    ).toThrow();
  });
  it("reserve→dispatch→complete usa role/tabelas USD e COMMIT antes do retorno", async () => {
    const sql = hostedMock();
    const call = key();
    const ledger = createPostgresObservedHostedCallLedger({
      pool: sql.pool,
      policy,
      authorize: async () => true
    });
    const reserved = await ledger.reserve(call, quote);
    if (reserved.status !== "reserved") throw new Error();
    expect(sql.client.query.mock.calls.at(-1)?.[0]).toBe("COMMIT");
    await ledger.dispatch(call, reserved.owner);
    sql.pause();
    await ledger.complete(call, reserved.owner, "synthetic-result");
    expect(sql.snapshot().calls[0]?.status).toBe("completed");
    expect(sql.snapshot().daily[0]?.committed).toBe(quote.maximumCostMicrounits);
    await expect(ledger.reserve(call, quote)).rejects.toThrow();
    expect(sql.client.query).toHaveBeenCalledWith("SET LOCAL ROLE app_observed_ai_executor");
    expect(sql.client.query.mock.calls.some(([text]) => text.includes("app.hosted_call_"))).toBe(
      false
    );
  });
  it("revogação antes de replay nega antes de conectar/ler resultado", async () => {
    const sql = hostedMock();
    let allowed = true;
    const call = key();
    const ledger = createPostgresObservedHostedCallLedger({
      pool: sql.pool,
      policy,
      authorize: async () => allowed
    });
    const reserved = await ledger.reserve(call, quote);
    if (reserved.status !== "reserved") throw new Error();
    await ledger.dispatch(call, reserved.owner);
    await ledger.complete(call, reserved.owner, "synthetic");
    expect(await ledger.reserve(call, quote)).toEqual({ status: "completed", value: "synthetic" });
    const before = sql.connect.mock.calls.length;
    allowed = false;
    await expect(ledger.reserve(call, quote)).rejects.toThrow();
    expect(sql.connect).toHaveBeenCalledTimes(before);
  });
  it.each(["call_policy_conflict", "call_uncertain", "SYNTHETIC_PRIVATE_CONNECTION"])(
    "falha de escrita %s faz rollback/nega sem fallback",
    async (message) => {
      const sql = hostedMock();
      sql.setFailure(message);
      const ledger = createPostgresObservedHostedCallLedger({
        pool: sql.pool,
        policy,
        authorize: async () => true
      });
      await expect(ledger.reserve(key(), quote)).rejects.toMatchObject({
        code: message.startsWith("call_") ? message : "ledger_unavailable"
      });
      expect(sql.snapshot().calls).toHaveLength(0);
      expect(sql.snapshot().daily).toHaveLength(0);
      expect(sql.client.query).toHaveBeenCalledWith("ROLLBACK");
      expect(sql.client.release).toHaveBeenCalledOnce();
    }
  );
  it("escopo ou clock retornados incorretos impedem persistência", async () => {
    const sql = sqlMock((text) => {
      if (text.startsWith("SELECT last_seen_at")) return [{ last_seen_at: time + 1 }];
      if (text.includes("observed_consumption_matches")) return [{ current: true }];
      if (text.startsWith("SELECT floor")) return [{ time }];
      return [];
    });
    const ledger = createPostgresObservedHostedCallLedger({
      pool: sql.pool,
      policy,
      authorize: async () => true
    });
    await expect(ledger.reserve(key(), quote)).rejects.toThrow();
    expect(sql.client.query).toHaveBeenCalledWith("ROLLBACK");
  });
  it("store operacional exige recibo USD e envia somente hash do token", async () => {
    const item = request();
    let result: BudgetMutation = { receipt: publicBudgetReceipt(receipt(item)), claimed: false };
    const sql = sqlMock((text) =>
      text.includes("mutate_observed_operation_budget") ? [{ result }] : []
    );
    const store = createPostgresObservedOperationBudgetStore(sql.pool);
    expect((await store.mutate("reserve", item)).receipt.currency).toBe("USD");
    await store.mutate("reserve", item, { token: "a".repeat(43) });
    const call = sql.client.query.mock.calls
      .filter(([text]) => text.includes("mutate_observed_operation_budget"))
      .at(-1)!;
    expect(call[1]?.[2]).toBe(budgetDigest("a".repeat(43)));
    expect(JSON.stringify(call)).not.toContain("a".repeat(43));
    result = { ...result, receipt: { ...result.receipt, currency: "BRL" } };
    await expect(store.mutate("reserve", item)).rejects.toMatchObject({ code: "unavailable" });
  });
  it.each(["denied", "conflict", "limit", "unknown", "unavailable"])(
    "mapeia erro SQL %s sem expor a mensagem original",
    async (code) => {
      const sql = sqlMock((text) => {
        if (text.includes("mutate_observed_operation_budget")) throw new Error(`budget_${code}`);
        return [];
      });
      await expect(
        createPostgresObservedOperationBudgetStore(sql.pool).mutate("reserve", request())
      ).rejects.toMatchObject({ code });
      expect(sql.client.query).toHaveBeenCalledWith("ROLLBACK");
      expect(sql.client.release).toHaveBeenCalledOnce();
    }
  );
  it("nega role arbitrária e resposta com token aberto/claim incompatível", async () => {
    const item = request();
    const row = publicBudgetReceipt(receipt(item));
    const sql = sqlMock((text) =>
      text.includes("mutate_observed_operation_budget")
        ? [{ result: { receipt: { ...row, tokenHash: budgetDigest("secret") }, claimed: true } }]
        : []
    );
    expect(() =>
      createPostgresObservedOperationBudgetStore(sql.pool, "postgres" as "app_runtime")
    ).toThrow();
    await expect(
      createPostgresObservedOperationBudgetStore(sql.pool).mutate("reserve", item)
    ).rejects.toThrow();
    await expect(
      createPostgresObservedOperationBudgetStore(sql.pool).mutate("reserve", item, {
        token: "invalid"
      })
    ).rejects.toMatchObject({ code: "denied" });
  });
});

describe("052 preparado - contrato textual, não prova de execução PostgreSQL", () => {
  it("preserva semântica 043 exceto somas monetárias; adiciona auth/janela e cercas sem cascade", async () => {
    const sql = await readFile(
      "infrastructure/database/prepared/052_observed_consumption_usd.sql",
      "utf8"
    );
    expect(await readdir("infrastructure/database")).not.toContain(
      "052_observed_consumption_usd.sql"
    );
    expect(sql).toContain("m.role_key='manager'");
    expect(sql).toContain("m.revision=v_scope->>'membershipRevision'");
    expect(sql).toContain("v_active>=v_policy.global_concurrent");
    expect(sql).toContain("v_row.token_hash IS DISTINCT FROM p_token_hash");
    expect(sql).toContain(
      "p_actual_cost NOT BETWEEN 0 AND (v_row.request->>'maximumCostMicrounits')::bigint"
    );
    expect(sql).not.toMatch(
      /v_cost\+v_amount|global_daily_cost|scope_daily_cost|ON DELETE CASCADE/iu
    );
    expect(sql).not.toMatch(
      /INSERT INTO app\.observed_consumption_policy|UPDATE app\.operation_budget_policy|UPDATE app\.operation_budget_receipts/iu
    );
    expect(sql).toContain("app.observed_consumption_matches");
    expect(sql).toContain("allowed_user_ids");
    expect(sql).toContain("legacy_operation_consumption_identity BEFORE INSERT OR UPDATE");
    expect(sql).toContain("legacy_hosted_consumption_identity BEFORE INSERT OR UPDATE");
    expect(sql).toContain("IF NOT v_exists THEN RAISE EXCEPTION 'call_uncertain'");
    expect(sql).toContain(
      "LOCK TABLE app.operation_budget_receipts,app.hosted_call_records IN SHARE ROW EXCLUSIVE MODE"
    );
    expect(sql).not.toMatch(
      /GRANT app_observed_ai_executor TO|GRANT .* ON app\.observed_.* TO app_runtime/iu
    );
  });
});
