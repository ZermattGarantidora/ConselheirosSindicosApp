import { describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import { createApiOperationControl } from "../../apps/api/app/operation-control.js";
import {
  assertObservedExecutionReady,
  createObservedApiOperationControl,
  createObservedExecutionAuthorizer,
  observedApiExecutionConfiguration,
  observedExecutionBindingRevision,
  type ObservedApiExecutionConfiguration,
  type ObservedApiRuntimeInput
} from "../../apps/api/security/observed-execution.js";
import { persistentExecutionConfiguration } from "../../apps/api/security/persistent-execution.js";
import { observedPolicyRevision } from "../../apps/api/security/observed-consumption-state.js";
import { createSyntheticObservedConsumption } from "../../apps/api/security/observed-consumption.js";
import {
  budgetDigest,
  type BudgetRequest,
  type OperationBudgetStore
} from "../../apps/api/security/operation-budget.js";
import { observedExecutionFixture, observedFixtureNow } from "../fixtures/observed-execution.js";

function database() {
  const state = { allowed: true, ready: true, current: true, fail: "", rollbackFails: false };
  const client = {
    query: vi.fn(async (sql: string, _values?: unknown[]) => {
      void _values;
      if ((state.fail && sql.includes(state.fail)) || (sql === "ROLLBACK" && state.rollbackFails))
        throw new Error("PRIVATE_DATABASE_DETAILS");
      if (sql.includes("AS allowed")) return { rows: [{ allowed: state.allowed }] };
      if (sql.includes("AS ready")) return { rows: [{ ready: state.ready }] };
      if (sql.includes("AS current")) return { rows: [{ current: state.current }] };
      return { rows: [] };
    }),
    release: vi.fn()
  };
  const pool = { connect: vi.fn(async () => client) } as unknown as Pick<Pool, "connect">;
  return { state, client, pool };
}
function fixture() {
  const f = observedExecutionFixture(),
    db = database();
  let clock = observedFixtureNow;
  const storage = createSyntheticObservedConsumption({
    confirmation: "synthetic-only",
    policy: f.input.consumptionPolicy,
    authorizeOperation: async () => true,
    now: () => new Date(clock)
  });
  const makeControl = (store: OperationBudgetStore = storage.ports.operationStore) =>
    createObservedApiOperationControl({
      pool: db.pool,
      configuration: f.configuration,
      store,
      now: () => clock
    });
  return {
    ...f,
    ...db,
    storage,
    makeControl,
    advance: (time: number) => {
      clock = time;
    }
  };
}

// Regression from independent review: the route can be revoked while SQL admission commits.
function contextRevocationFixture(revokeAtCommit: number) {
  const f = fixture();
  const route = { current: true, commits: 0, effects: 0 };
  f.client.query.mockImplementation(async (sql: string) => {
    if (sql === "COMMIT" && ++route.commits === revokeAtCommit) route.current = false;
    return { rows: sql.includes("AS allowed") ? [{ allowed: true }] : [] };
  });
  const operation = { ...f.operation, revalidate: async () => route.current };
  return { ...f, route, operation, control: f.makeControl() };
}

describe("Spec 087 - composicao observada preparada", () => {
  it("AC-8701/8703: ausencia continua negada e sem I/O", async () => {
    const f = fixture(),
      effect = vi.fn();
    expect(observedApiExecutionConfiguration({}, undefined)).toBeUndefined();
    await expect(
      createObservedApiOperationControl({ pool: f.pool }).execute(f.operation, effect)
    ).rejects.toMatchObject({ code: "denied" });
    expect(f.pool.connect).not.toHaveBeenCalled();
    expect(effect).not.toHaveBeenCalled();
  });
  it("AC-8701: congela os dois manifests e o vinculo sem alterar entradas", () => {
    const f = fixture();
    expect(Object.isFrozen(f.configuration)).toBe(true);
    expect(Object.isFrozen(f.configuration.binding)).toBe(true);
    expect(Object.isFrozen(f.configuration.consumption.allowedUserIds)).toBe(true);
    expect(Object.isFrozen(f.configuration.execution.policy.maximumCostMicrounits)).toBe(true);
    (f.input.consumptionPolicy.allowedUserIds as string[]).push(
      "33333333-3333-4333-8333-333333333333"
    );
    expect(f.configuration.consumption.allowedUserIds).toHaveLength(1);
  });
  it.each([
    [
      "binding hash",
      (f: ReturnType<typeof observedExecutionFixture>) => ({
        ...f.input,
        binding: { ...f.input.binding, revision: "a".repeat(64) }
      })
    ],
    [
      "execution hash",
      (f: ReturnType<typeof observedExecutionFixture>) => ({
        ...f.input,
        binding: { ...f.input.binding, executionPolicyRevision: "a".repeat(64) }
      })
    ],
    [
      "consumption hash",
      (f: ReturnType<typeof observedExecutionFixture>) => ({
        ...f.input,
        binding: { ...f.input.binding, consumptionPolicyRevision: "a".repeat(64) }
      })
    ],
    [
      "unknown field",
      (f: ReturnType<typeof observedExecutionFixture>) => ({ ...f.input, wildcard: true })
    ],
    [
      "unknown binding field",
      (f: ReturnType<typeof observedExecutionFixture>) => ({
        ...f.input,
        binding: { ...f.input.binding, wildcard: true }
      })
    ],
    [
      "version",
      (f: ReturnType<typeof observedExecutionFixture>) => ({
        ...f.input,
        binding: { ...f.input.binding, version: 2 }
      })
    ],
    [
      "approval",
      (f: ReturnType<typeof observedExecutionFixture>) => ({
        ...f.input,
        binding: { ...f.input.binding, approvalReference: "" }
      })
    ]
  ])("AC-8701: recusa %s", (_label, change) => {
    const f = observedExecutionFixture();
    expect(() =>
      observedApiExecutionConfiguration(
        f.environment,
        change(f) as ObservedApiRuntimeInput,
        () => observedFixtureNow
      )
    ).toThrow();
  });
  it.each(["dataPolicyRevision", "expiresAt", "allowedUserIds", "enabled"] as const)(
    "AC-8701: recusa divergencia %s mesmo com hashes refeitos",
    (field) => {
      const f = observedExecutionFixture();
      const { revision: _old, ...definition } = f.input.consumptionPolicy;
      void _old;
      const changed = {
        ...definition,
        [field]:
          field === "enabled"
            ? false
            : field === "allowedUserIds"
              ? ["33333333-3333-4333-8333-333333333333"]
              : field === "expiresAt"
                ? new Date(observedFixtureNow + 900_000).toISOString()
                : "different-fixture"
      };
      const consumptionPolicy = { ...changed, revision: observedPolicyRevision(changed) };
      const { revision: _binding, ...binding } = {
        ...f.input.binding,
        consumptionPolicyRevision: consumptionPolicy.revision
      };
      void _binding;
      expect(() =>
        observedApiExecutionConfiguration(
          f.environment,
          {
            consumptionPolicy,
            binding: { ...binding, revision: observedExecutionBindingRevision(binding) }
          },
          () => observedFixtureNow
        )
      ).toThrow();
    }
  );
  it.each(["ALVITRA_HOSTED_DOCUMENT_POLICY", "ALVITRA_HOSTED_AUTHORING_POLICY"])(
    "AC-8706: filho sintetico %s nao e promovido para real",
    (name) => {
      const f = observedExecutionFixture();
      expect(() =>
        observedApiExecutionConfiguration(
          { ...f.environment, [name]: "{}" },
          f.input,
          () => observedFixtureNow
        )
      ).toThrow();
    }
  );
  it("AC-8703: v3 no env legado continua invalido e config forjada e recusada", () => {
    const f = fixture();
    expect(() =>
      persistentExecutionConfiguration({
        ...f.environment,
        ALVITRA_PERSISTENT_EXECUTION_POLICY: JSON.stringify(f.input.consumptionPolicy)
      })
    ).toThrow();
    expect(() =>
      createObservedApiOperationControl({
        pool: f.pool,
        configuration: structuredClone(f.configuration) as ObservedApiExecutionConfiguration
      })
    ).toThrow();
    expect(f.pool.connect).not.toHaveBeenCalled();
  });
  it("AC-8705: autoriza com snapshots dos dois hashes, contexto e transacao privada", async () => {
    const f = fixture(),
      control = f.makeControl();
    const proof = control.replayProof!(f.operation);
    const permit = createObservedExecutionAuthorizer({
      pool: f.pool,
      configuration: f.configuration,
      now: () => observedFixtureNow
    });
    expect(await permit(proof)).toBe(true);
    const call = f.client.query.mock.calls.find(([sql]) => sql.includes("AS allowed"))!;
    const values = call[1]!.map((value) => JSON.parse(String(value)));
    expect(values).toEqual([
      f.configuration.binding,
      f.configuration.execution.policy,
      f.configuration.consumption,
      proof
    ]);
    expect(f.client.query.mock.calls.map(([sql]) => sql).slice(0, 3)).toEqual([
      "BEGIN READ ONLY",
      "SET LOCAL ROLE app_runtime",
      "SET LOCAL statement_timeout = '5s'"
    ]);
    expect(f.client.query.mock.calls.at(-1)?.[0]).toBe("COMMIT");
  });
  it.each(["BEGIN", "SET LOCAL ROLE", "set_config", "AS allowed", "COMMIT"])(
    "AC-8705: falha %s nunca confirma permissao",
    async (phase) => {
      const f = fixture();
      f.state.fail = phase;
      const permit = createObservedExecutionAuthorizer({
        pool: f.pool,
        configuration: f.configuration,
        now: () => observedFixtureNow
      });
      expect(await permit(f.makeControl().replayProof!(f.operation))).toBe(false);
      expect(f.client.query.mock.calls.at(-1)?.[0]).toBe("ROLLBACK");
      expect(f.client.release).toHaveBeenCalledWith(undefined);
    }
  );
  it("AC-8705: descarta conexao se rollback falhar", async () => {
    const f = fixture();
    f.state.fail = "AS allowed";
    f.state.rollbackFails = true;
    const permit = createObservedExecutionAuthorizer({
      pool: f.pool,
      configuration: f.configuration,
      now: () => observedFixtureNow
    });
    expect(await permit(f.makeControl().replayProof!(f.operation))).toBe(false);
    expect(f.client.release).toHaveBeenCalledWith(true);
  });
  it.each(["kind", "policy", "cost", "user", "account"])(
    "AC-8704: recusas locais %s nao acessam o pool",
    async (field) => {
      const f = fixture(),
        proof = f.makeControl().replayProof!(f.operation);
      const raw = {
        ...proof,
        ...(field === "kind"
          ? { kind: "ocr" }
          : field === "policy"
            ? { policyRevision: "a".repeat(64) }
            : field === "cost"
              ? { maximumCostMicrounits: 1 }
              : {
                  scope:
                    field === "account"
                      ? { kind: "account", userId: proof.scope.userId }
                      : { ...proof.scope, userId: "33333333-3333-4333-8333-333333333333" }
                })
      } as BudgetRequest;
      const permit = createObservedExecutionAuthorizer({
        pool: f.pool,
        configuration: f.configuration,
        now: () => observedFixtureNow
      });
      expect(await permit(raw)).toBe(false);
      expect(f.pool.connect).not.toHaveBeenCalled();
    }
  );
  it("AC-8704: conserva ID logico, receipt USD e efeito unico", async () => {
    const f = fixture(),
      control = f.makeControl(),
      effect = vi.fn(async () => "synthetic-result");
    const legacy = createApiOperationControl({
      store: f.storage.ports.operationStore,
      policyRevision: "a".repeat(64),
      maximumCostMicrounits: { setup: 1, question: 1, upload: 0 }
    });
    expect(control.replayProof!(f.operation).operationId).toBe(
      legacy.replayProof!(f.operation).operationId
    );
    expect(await control.execute(f.operation, effect)).toBe("synthetic-result");
    await expect(control.execute(f.operation, effect)).rejects.toBeDefined();
    expect(effect).toHaveBeenCalledTimes(1);
    const state = await f.storage.snapshot();
    expect(state.operations).toHaveLength(1);
    expect(state.operations[0]).toMatchObject({
      state: "completed",
      currency: "USD",
      request: { maximumCostMicrounits: 20 }
    });
  });
  it("AC-8704: revogacao depois do claim impede envio e conserva unknown", async () => {
    const f = fixture(),
      effect = vi.fn(async () => "synthetic-result");
    const store: OperationBudgetStore = {
      mutate: async (action, request, details) => {
        const result = await f.storage.ports.operationStore.mutate(action, request, details);
        if (action === "start") f.state.allowed = false;
        return result;
      }
    };
    const control = f.makeControl(store);
    await expect(control.execute(f.operation, effect)).rejects.toMatchObject({ code: "denied" });
    expect(effect).not.toHaveBeenCalled();
    expect((await f.storage.snapshot()).operations[0]).toMatchObject({
      state: "unknown",
      currency: "USD"
    });
    f.state.allowed = true;
    await expect(control.execute(f.operation, effect)).rejects.toMatchObject({ code: "unknown" });
    expect(effect).not.toHaveBeenCalled();
  });
  it("AC-8704: sessao revogada no COMMIT pre-efeito nega envio e conserva unknown", async () => {
    const f = contextRevocationFixture(3);
    await expect(
      f.control.execute(f.operation, async () => {
        f.route.effects++;
        return "FICTICIO. Efeito que deve ser negado.";
      })
    ).rejects.toMatchObject({ code: "denied" });
    expect(f.route.current).toBe(false);
    expect(f.route.effects).toBe(0);
    expect((await f.storage.snapshot()).operations[0]).toMatchObject({ state: "unknown" });
  });
  it("AC-8705: replay nega sessao revogada durante COMMIT de admissao", async () => {
    const f = contextRevocationFixture(1);
    expect(
      await f.control.authorizeReplay!(f.control.replayProof!(f.operation), f.operation.revalidate)
    ).toBe(false);
    expect(f.route.current).toBe(false);
    expect(f.route.effects).toBe(0);
  });
  it("AC-8704: sessao revogada na admissao final impede entrega sem apagar completed", async () => {
    const f = contextRevocationFixture(4);
    let delivered = false;
    await f.control
      .execute(f.operation, async () => {
        f.route.effects++;
        return "FICTICIO. Resultado privado.";
      })
      .then(() => {
        delivered = true;
      })
      .catch(() => undefined);
    expect(f.route.effects).toBe(1);
    expect(f.route.current).toBe(false);
    expect(delivered).toBe(false);
    expect((await f.storage.snapshot()).operations[0]).toMatchObject({ state: "completed" });
  });
  it("AC-8704: controle sem revogacao executa uma vez e nao repete", async () => {
    const f = contextRevocationFixture(99);
    expect(
      await f.control.execute(f.operation, async () => {
        f.route.effects++;
        return "FICTICIO. Positivo.";
      })
    ).toBe("FICTICIO. Positivo.");
    await expect(
      f.control.execute(f.operation, async () => {
        f.route.effects++;
        return "FICTICIO. Duplicado.";
      })
    ).rejects.toMatchObject({ code: "already_completed" });
    expect(f.route.effects).toBe(1);
  });
  it.each([1, 2])(
    "AC-8704: revogacao no COMMIT %i anterior ao efeito continua negada",
    async (phase) => {
      const f = contextRevocationFixture(phase);
      await expect(
        f.control.execute(f.operation, async () => {
          f.route.effects++;
          return "FICTICIO. Negado.";
        })
      ).rejects.toMatchObject({ code: "denied" });
      expect(f.route.effects).toBe(0);
    }
  );
  it("AC-8705: janela expirada durante a ultima revalidacao da rota nega replay", async () => {
    const f = fixture(),
      control = f.makeControl();
    let validations = 0;
    const revalidate = async () => {
      if (++validations === 2) f.advance(Date.parse(f.configuration.consumption.expiresAt));
      return true;
    };
    expect(await control.authorizeReplay!(control.replayProof!(f.operation), revalidate)).toBe(
      false
    );
    expect(validations).toBe(2);
  });
  it("AC-8705: replay antigo precisa de permissao atual e janela nao expirada", async () => {
    const f = fixture(),
      control = f.makeControl(),
      proof = control.replayProof!(f.operation);
    expect(await control.authorizeReplay!(proof, async () => true)).toBe(true);
    f.state.allowed = false;
    expect(await control.authorizeReplay!(proof, async () => true)).toBe(false);
    f.state.allowed = true;
    f.advance(Date.parse(f.configuration.consumption.expiresAt));
    expect(await control.authorizeReplay!(proof, async () => true)).toBe(false);
  });
  it.each(["ready", "current"] as const)("AC-8703: preflight falha sem %s", async (field) => {
    const f = fixture();
    f.state[field] = false;
    await expect(
      assertObservedExecutionReady(f.pool, f.configuration, () => observedFixtureNow)
    ).rejects.toThrow("O banco");
    expect(f.client.query.mock.calls.at(-1)?.[0]).toBe("ROLLBACK");
    expect(
      f.client.query.mock.calls.some(([sql]) =>
        /INSERT|UPDATE|DELETE|CREATE/.test(sql.replaceAll("SELECT,INSERT,UPDATE,DELETE", ""))
      )
    ).toBe(false);
  });
  it("AC-8703: preflight positivo exige esquema e binding antes de commit", async () => {
    const f = fixture();
    await assertObservedExecutionReady(f.pool, f.configuration, () => observedFixtureNow);
    expect(f.client.query.mock.calls.at(-1)?.[0]).toBe("COMMIT");
    expect(f.client.query.mock.calls.find(([sql]) => sql.includes("AS current"))?.[1]).toHaveLength(
      3
    );
  });
  it("AC-8701: alterar modelo ou custo troca o hash de execucao e do binding", () => {
    const f = observedExecutionFixture();
    for (const changed of [
      { ...f.execution, answerModel: "synthetic-model" },
      {
        ...f.execution,
        maximumCostMicrounits: { ...f.execution.maximumCostMicrounits, question: 21 }
      }
    ]) {
      const { revision: _old, ...definition } = {
        ...f.input.binding,
        executionPolicyRevision: budgetDigest(changed)
      };
      void _old;
      const binding = { ...definition, revision: observedExecutionBindingRevision(definition) };
      expect(binding.revision).not.toBe(f.input.binding.revision);
      const env = {
        ...f.environment,
        OPENAI_ANSWER_MODEL: changed.answerModel,
        ALVITRA_PERSISTENT_EXECUTION_POLICY: JSON.stringify(changed)
      };
      expect(
        observedApiExecutionConfiguration(env, { ...f.input, binding }, () => observedFixtureNow)
          ?.binding
      ).toEqual(binding);
      // Persisted acceptance of this distinct snapshot is covered by the guarded PostgreSQL suite.
    }
  });
});
