import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  budgetDigest,
  mutateBudgetLedger,
  type BudgetRequest
} from "../../apps/api/security/operation-budget.js";
import { hostedOperationId } from "../../apps/api/security/hosted-operation-budget.js";
import {
  createObservedConsumptionControls,
  createSyntheticObservedConsumption,
  observedConsumptionCheckpoint,
  observedConsumptionSummary,
  restoreObservedConsumption
} from "../../apps/api/security/observed-consumption.js";
import {
  claimConsumptionIdentity,
  observedAmount,
  observedPolicyIsCurrent,
  observedPolicyRevision,
  validateConsumptionIdentity,
  validateObservedConsumptionPolicy,
  validateObservedConsumptionState,
  type ConsumptionIdentity,
  type ObservedConsumptionPolicy,
  type ObservedConsumptionState
} from "../../apps/api/security/observed-consumption-state.js";
import { type HostedCallKey } from "../../apps/api/documents/hosted-call-ledger.js";
import { type ObservedHostedQuote } from "../../apps/api/documents/observed-hosted-call-ledger.js";
import { persistentExecutionConfiguration } from "../../apps/api/security/persistent-execution.js";

const userId = "00000000-0000-4000-8000-000000000001";
const otherUser = "00000000-0000-4000-8000-000000000002";
const condominiumId = "10000000-0000-4000-8000-000000000001";
const otherCondominium = "10000000-0000-4000-8000-000000000002";
const token = "a".repeat(43);
function policy(
  overrides: Partial<Omit<ObservedConsumptionPolicy, "revision">> = {}
): ObservedConsumptionPolicy {
  const value = {
    version: 3 as const,
    namespace: "real-usd" as const,
    monetaryMode: "observe" as const,
    currency: "USD" as const,
    enabled: true,
    approvalReference: "synthetic-test-only",
    dataPolicyRevision: "synthetic-observe-fixture",
    startsAt: "2026-12-03T00:00:00.000Z",
    expiresAt: "2026-12-06T00:00:00.000Z",
    allowedUserIds: [userId, otherUser],
    scopeDailyOperations: 20,
    globalDailyOperations: 40,
    scopeConcurrent: 4,
    globalConcurrent: 8,
    ...overrides
  };
  return { ...value, revision: observedPolicyRevision(value) };
}
function request(current = policy(), overrides: Partial<BudgetRequest> = {}): BudgetRequest {
  return {
    scope: { kind: "tenant", userId, condominiumId, membershipRevision: "synthetic-membership-v1" },
    operationId: randomUUID(),
    kind: "question",
    payloadHash: budgetDigest("synthetic-input"),
    policyRevision: current.revision,
    maximumCostMicrounits: 80_000_000,
    ...overrides
  };
}
function documentInput(current = policy()) {
  const hash = budgetDigest(randomUUID());
  const key: HostedCallKey = {
    condominiumId,
    requestHash: hash,
    policyRevision: current.revision,
    documentVersionIds: ["synthetic-version"]
  };
  const quote: ObservedHostedQuote = {
    currency: "USD",
    tariffVersion: "synthetic-quote",
    maximumCostMicrounits: 80_000_000
  };
  return {
    key,
    quote,
    request: request(current, {
      operationId: hostedOperationId(condominiumId, hash),
      payloadHash: hash,
      maximumCostMicrounits: quote.maximumCostMicrounits
    })
  };
}
function fixture(current = policy(), saved?: ObservedConsumptionState) {
  let time = new Date("2026-12-03T12:00:00Z");
  let authorized = true;
  const storage = createSyntheticObservedConsumption({
    confirmation: "synthetic-only",
    policy: current,
    ...(saved === undefined ? {} : { state: saved }),
    now: () => time,
    authorizeOperation: async () => authorized,
    authorizeHostedCall: async () => authorized
  });
  const controls = createObservedConsumptionControls({
    policy: current,
    ports: storage.ports,
    authorize: async () => authorized,
    now: () => time
  });
  return {
    ...storage,
    controls,
    advance: (next: string) => {
      time = new Date(next);
    },
    revoke: () => {
      authorized = false;
    }
  };
}
const operationIdentity = (item: BudgetRequest): Omit<ConsumptionIdentity, "namespace"> => ({
  kind: "operation",
  key: `tenant:${condominiumId}:${item.operationId}`
});
const hostedIdentity = (key: HostedCallKey): Omit<ConsumptionIdentity, "namespace"> => ({
  kind: "hosted-call",
  key: `${key.condominiumId}:${key.requestHash}`
});

describe("RQ-1108 / AC-1115 - observação sem teto em namespace separado", () => {
  it("ultrapassa US$100 sem alterar os caps BRL e distingue compromisso de fatura", async () => {
    const f = fixture();
    const provider = vi.fn(async () => "synthetic-result");
    await f.controls.executeOperation(request(), provider);
    await f.controls.executeOperation(request(), provider);
    const snapshot = await f.snapshot();
    expect(provider).toHaveBeenCalledTimes(2);
    expect(observedConsumptionSummary(snapshot)).toEqual({
      namespace: "real-usd",
      currency: "USD",
      operations: 2,
      committedUpperBoundMicrounits: 160_000_000,
      accountedCompletionMicrounits: 160_000_000,
      observedProviderBillMicrounits: null,
      billingObservation: "not-observed"
    });
    const legacy = {
      policy: {
        enabled: true,
        revision: policy().revision,
        currency: "BRL" as const,
        scopeDailyCost: 100_000_000,
        globalDailyCost: 100_000_000,
        scopeDailyOperations: 20,
        globalDailyOperations: 40,
        scopeConcurrent: 4,
        globalConcurrent: 8
      },
      receipts: []
    };
    mutateBudgetLedger(legacy, "reserve", request(), {}, new Date("2026-12-03T12:00:00Z"));
    expect(() =>
      mutateBudgetLedger(legacy, "reserve", request(), {}, new Date("2026-12-03T12:00:00Z"))
    ).toThrow();
  });
  it("default negativo e portas ausentes nunca chamam provedor", async () => {
    const provider = vi.fn();
    await expect(
      createObservedConsumptionControls().executeOperation(request(), provider)
    ).rejects.toMatchObject({ code: "denied" });
    const noAuthorization = createSyntheticObservedConsumption({
      confirmation: "synthetic-only",
      policy: policy(),
      now: () => new Date("2026-12-03T12:00:00Z")
    });
    await expect(
      noAuthorization.ports.operationStore.mutate("reserve", request())
    ).rejects.toMatchObject({ code: "denied" });
    await expect(
      noAuthorization.ports.callLedger.reserve(documentInput().key, documentInput().quote)
    ).rejects.toThrow();
    await expect(
      createObservedConsumptionControls({
        policy: policy(),
        ports: fixture().ports
      }).executeOperation(request(), provider)
    ).rejects.toMatchObject({ code: "denied" });
    expect(provider).not.toHaveBeenCalled();
  });
  it("AC-7813: startup v1 continua recusando manifesto observe/v3 antes de qualquer pool", () => {
    expect(persistentExecutionConfiguration({})).toBeUndefined();
    expect(() =>
      persistentExecutionConfiguration({
        ALVITRA_PERSISTENT_EXECUTION_POLICY: JSON.stringify(policy()),
        OPENAI_API_KEY: "synthetic-not-a-key"
      })
    ).toThrow();
  });
  it.each([
    { version: 1 },
    { namespace: "legacy" },
    { monetaryMode: "cap" },
    { currency: "BRL" },
    { enabled: "true" },
    { approvalReference: "" },
    { dataPolicyRevision: "synthetic-only" },
    { startsAt: "invalid" },
    { expiresAt: "2026-12-01T00:00:00.000Z" },
    { allowedUserIds: [] },
    { allowedUserIds: [userId, userId] },
    { allowedUserIds: ["malformed"] },
    { scopeConcurrent: 0 },
    { globalDailyOperations: Infinity },
    { globalDailyCost: 100_000_000 },
    { revision: "a".repeat(64) }
  ])("nega política inválida/ambígua %j", (change) => {
    const valid = policy();
    const changed = { ...valid, ...change } as ObservedConsumptionPolicy;
    expect(() => validateObservedConsumptionPolicy(changed)).toThrow();
  });
  it.each([
    { enabled: false },
    { allowedUserIds: [otherUser] },
    { expiresAt: "2026-12-03T11:59:00.000Z" }
  ])("política corrente impede dispatch %j", async (change) => {
    const current = policy(change);
    const f = fixture(current);
    const provider = vi.fn();
    await expect(
      f.controls.executeDocument(documentInput(current), provider)
    ).rejects.toMatchObject({ code: "denied" });
    expect(provider).not.toHaveBeenCalled();
    expect((await f.snapshot()).operations).toHaveLength(0);
  });
  it("limite por operação e quotas técnicas continuam válidos", async () => {
    const current = policy({ scopeDailyOperations: 1 });
    const f = fixture(current);
    await f.controls.executeOperation(request(current), async () => "first");
    await expect(f.controls.executeOperation(request(current), vi.fn())).rejects.toMatchObject({
      code: "limit"
    });
    expect(observedAmount(1_000_000_000_000)).toBe(true);
    expect(observedAmount(1_000_000_000_001)).toBe(false);
    expect(observedPolicyIsCurrent(current, NaN)).toBe(false);
  });
});

describe("AC-7217/7218 - dois ledgers, escopo e replay", () => {
  it("reserva→start→complete e replay de documento usam um provedor e um compromisso", async () => {
    const f = fixture();
    const input = documentInput();
    const provider = vi.fn(async () => ({ synthetic: "private-result" }));
    expect(await f.controls.executeDocument(input, provider)).toEqual({
      synthetic: "private-result"
    });
    expect(await f.controls.executeDocument(input, provider)).toEqual({
      synthetic: "private-result"
    });
    expect(provider).toHaveBeenCalledTimes(1);
    const state = await f.snapshot();
    expect(state.operations).toHaveLength(1);
    expect(state.operations[0]?.state).toBe("completed");
    expect(state.hosted.calls[0]?.status).toBe("completed");
    expect(state.hosted.daily[0]?.committed).toBe(input.quote.maximumCostMicrounits);
    expect(state.identities).toHaveLength(2);
    expect(observedConsumptionSummary(state).committedUpperBoundMicrounits).toBe(
      input.quote.maximumCostMicrounits
    );
  });
  it("revoga autorização e política ANTES de retornar replay concluído", async () => {
    const f = fixture();
    const input = documentInput();
    const provider = vi.fn(async () => "private-result");
    await f.controls.executeDocument(input, provider);
    f.revoke();
    await expect(f.controls.executeDocument(input, provider)).rejects.toMatchObject({
      code: "denied"
    });
    expect(provider).toHaveBeenCalledTimes(1);
    const other = fixture();
    const second = documentInput();
    await other.controls.executeDocument(second, provider);
    await other.configure(policy({ approvalReference: "synthetic-policy-revision-2" }));
    await expect(other.controls.executeDocument(second, provider)).rejects.toMatchObject({
      code: "denied"
    });
    expect(provider).toHaveBeenCalledTimes(2);
  });
  it.each(["user", "condominium", "hash", "operation", "revision", "quote"])(
    "replay/dispatch rejeita divergência de %s",
    async (field) => {
      const f = fixture();
      const input = documentInput();
      const provider = vi.fn(async () => "private-result");
      await f.controls.executeDocument(input, provider);
      const changed = structuredClone(input);
      if (field === "user")
        changed.request = {
          ...changed.request,
          scope: { ...changed.request.scope, userId: otherUser }
        };
      if (field === "condominium")
        changed.key = { ...changed.key, condominiumId: otherCondominium };
      if (field === "hash")
        changed.request = { ...changed.request, payloadHash: budgetDigest("other") };
      if (field === "operation")
        changed.request = { ...changed.request, operationId: randomUUID() };
      if (field === "revision") changed.key = { ...changed.key, policyRevision: "b".repeat(64) };
      if (field === "quote") changed.quote = { ...changed.quote, maximumCostMicrounits: 1 };
      await expect(f.controls.executeDocument(changed, provider)).rejects.toThrow();
      expect(provider).toHaveBeenCalledTimes(1);
    }
  );
  it("duas reservas intercaladas resultam em exatamente um envio", async () => {
    const f = fixture();
    const input = documentInput();
    let finish!: () => void;
    const barrier = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const provider = vi.fn(async () => {
      await barrier;
      return "synthetic";
    });
    const first = f.controls.executeDocument(input, provider);
    await vi.waitFor(() => expect(provider).toHaveBeenCalledTimes(1));
    await expect(f.controls.executeDocument(input, provider)).rejects.toThrow();
    finish();
    await expect(first).resolves.toBe("synthetic");
    expect((await f.snapshot()).operations).toHaveLength(1);
  });
  it("falha após envio mantém unknown/uncertain e revisão/dia novos não reenviam", async () => {
    const f = fixture();
    const input = documentInput();
    const provider = vi.fn(async () => {
      throw new Error("synthetic-network-unknown");
    });
    await expect(f.controls.executeDocument(input, provider)).rejects.toThrow();
    const state = await f.snapshot();
    expect(state.operations[0]?.state).toBe("unknown");
    expect(state.hosted.calls[0]?.status).toBe("uncertain");
    f.advance("2026-12-04T12:00:00Z");
    await expect(f.controls.executeDocument(input, provider)).rejects.toThrow();
    const next = policy({ approvalReference: "synthetic-new" });
    await f.configure(next);
    const nextControls = createObservedConsumptionControls({
      policy: next,
      ports: f.ports,
      authorize: async () => true,
      now: () => new Date("2026-12-04T12:00:00Z")
    });
    await expect(
      nextControls.executeDocument(
        {
          ...input,
          key: { ...input.key, policyRevision: next.revision },
          request: { ...input.request, policyRevision: next.revision }
        },
        provider
      )
    ).rejects.toMatchObject({ code: "conflict" });
    expect(provider).toHaveBeenCalledTimes(1);
    expect((await f.snapshot()).hosted.daily[0]?.committed).toBe(input.quote.maximumCostMicrounits);
  });
  it("revogação/expiração após dispatch permite contabilizar mas impede entrega", async () => {
    const f = fixture();
    const input = documentInput();
    await expect(
      f.controls.executeDocument(input, async () => {
        f.revoke();
        f.advance("2026-12-06T12:00:00Z");
        return "synthetic-result";
      })
    ).rejects.toMatchObject({ code: "denied" });
    expect((await f.snapshot()).operations[0]?.state).toBe("completed");
    expect((await f.snapshot()).hosted.calls[0]?.status).toBe("completed");
  });
  it("revalida autorização após await do dispatch; revogação não envia e conserva unknown/uncertain", async () => {
    const f = fixture();
    const input = documentInput();
    let allowed = true;
    const provider = vi.fn(async () => "must-not-run");
    const ports = {
      ...f.ports,
      callLedger: {
        ...f.ports.callLedger,
        async dispatch(key: HostedCallKey, owner: string) {
          await f.ports.callLedger.dispatch(key, owner);
          allowed = false;
        }
      }
    };
    const controls = createObservedConsumptionControls({
      policy: policy(),
      ports,
      authorize: async () => allowed,
      now: () => new Date("2026-12-03T12:00:00Z")
    });
    await expect(controls.executeDocument(input, provider)).rejects.toMatchObject({
      code: "denied"
    });
    expect(provider).not.toHaveBeenCalled();
    const state = await f.snapshot();
    expect(state.operations[0]?.state).toBe("unknown");
    expect(state.hosted.calls[0]?.status).toBe("uncertain");
    expect(state.hosted.daily[0]?.committed).toBe(input.quote.maximumCostMicrounits);
    allowed = true;
    await expect(controls.executeDocument(input, provider)).rejects.toThrow();
    expect(provider).not.toHaveBeenCalled();
  });
  it.each(["authorize", "isCurrent"] as const)(
    "janela expira durante await de %s após dispatch: nenhum envio, unknown/uncertain e compromisso preservados",
    async (waitingAt) => {
      const f = fixture();
      const input = documentInput();
      let afterDispatch = false;
      let currentTime = new Date("2026-12-03T12:00:00Z");
      const expire = () => {
        currentTime = new Date(policy().expiresAt);
      };
      const provider = vi.fn(async () => "must-not-run");
      const ports = {
        ...f.ports,
        callLedger: {
          ...f.ports.callLedger,
          async dispatch(key: HostedCallKey, owner: string) {
            await f.ports.callLedger.dispatch(key, owner);
            afterDispatch = true;
          }
        },
        async isCurrent(current: ObservedConsumptionPolicy) {
          const valid = await f.ports.isCurrent(current);
          if (afterDispatch && waitingAt === "isCurrent") expire();
          return valid;
        }
      };
      const controls = createObservedConsumptionControls({
        policy: policy(),
        ports,
        now: () => currentTime,
        authorize: async () => {
          if (afterDispatch && waitingAt === "authorize") expire();
          return true;
        }
      });
      await expect(controls.executeDocument(input, provider)).rejects.toMatchObject({
        code: "denied"
      });
      expect(provider).not.toHaveBeenCalled();
      const state = await f.snapshot();
      expect(state.operations[0]?.state).toBe("unknown");
      expect(state.hosted.calls[0]?.status).toBe("uncertain");
      expect(state.hosted.daily[0]?.committed).toBe(input.quote.maximumCostMicrounits);
      expect(observedConsumptionSummary(state).committedUpperBoundMicrounits).toBe(
        input.quote.maximumCostMicrounits
      );
      await expect(controls.executeDocument(input, provider)).rejects.toMatchObject({
        code: "denied"
      });
      expect(provider).not.toHaveBeenCalled();
    }
  );
  it("quota concorrente considera unknown e não muda histórico ao negar", async () => {
    const current = policy({ scopeConcurrent: 1 });
    const f = fixture(current);
    await expect(
      f.controls.executeOperation(request(current), async () => {
        throw new Error();
      })
    ).rejects.toThrow();
    const before = await f.snapshot();
    await expect(f.controls.executeOperation(request(current), vi.fn())).rejects.toMatchObject({
      code: "limit"
    });
    expect(await f.snapshot()).toEqual(before);
  });
  it("revalida autorização após claim operacional aguardado antes do provedor", async () => {
    const f = fixture();
    let allowed = true;
    const provider = vi.fn();
    const controls = createObservedConsumptionControls({
      policy: policy(),
      ports: {
        ...f.ports,
        operationStore: {
          async mutate(action, request, details) {
            const result = await f.ports.operationStore.mutate(action, request, details);
            if (action === "start") allowed = false;
            return result;
          }
        }
      },
      authorize: async () => allowed,
      now: () => new Date("2026-12-03T12:00:00Z")
    });
    await expect(controls.executeOperation(request(), provider)).rejects.toThrow();
    expect(provider).not.toHaveBeenCalled();
    expect((await f.snapshot()).operations[0]?.state).toBe("unknown");
  });
});

describe("AC-7218 - cercas globais preservam legado/unknown sem converter moeda", () => {
  it.each(["operation", "hosted-call"] as const)(
    "cerca legada %s impede namespace novo",
    async (kind) => {
      const f = fixture();
      const input = documentInput();
      const identity =
        kind === "operation" ? operationIdentity(input.request) : hostedIdentity(input.key);
      await f.registerLegacyIdentity(identity);
      const provider = vi.fn();
      await expect(f.controls.executeDocument(input, provider)).rejects.toThrow();
      expect(provider).not.toHaveBeenCalled();
      expect((await f.snapshot()).identities.find((row) => row.kind === kind)?.namespace).toBe(
        "legacy"
      );
      expect((await f.snapshot()).hosted.calls).toHaveLength(0);
    }
  );
  it("cerca USD também impede inserção legada nas duas identidades", async () => {
    const f = fixture();
    const input = documentInput();
    await f.controls.executeDocument(input, async () => "synthetic");
    const before = await f.snapshot();
    await expect(f.registerLegacyIdentity(operationIdentity(input.request))).rejects.toMatchObject({
      code: "conflict"
    });
    await expect(f.registerLegacyIdentity(hostedIdentity(input.key))).rejects.toMatchObject({
      code: "conflict"
    });
    expect(await f.snapshot()).toEqual(before);
  });
  it("cerca órfã bloqueia reenvio e recibo sem cerca não é adotado", async () => {
    const identities: ConsumptionIdentity[] = [];
    const identity = { ...operationIdentity(request()), namespace: "real-usd" as const };
    claimConsumptionIdentity(identities, identity, false);
    expect(() => claimConsumptionIdentity(identities, identity, false)).toThrow();
    expect(() => claimConsumptionIdentity([], identity, true)).toThrow();
    const f = fixture();
    const input = documentInput();
    const state = await f.snapshot();
    state.identities.push({ ...hostedIdentity(input.key), namespace: "real-usd" });
    const restored = fixture(policy(), state);
    const provider = vi.fn();
    await expect(restored.controls.executeDocument(input, provider)).rejects.toThrow();
    expect(provider).not.toHaveBeenCalled();
  });
  it.each([
    {},
    { kind: "operation", key: "tenant:invalid:invalid", namespace: "real-usd" },
    { kind: "hosted-call", key: 1, namespace: "real-usd" },
    { kind: "operation", key: `tenant:${condominiumId}:${randomUUID()}`, namespace: "USD" }
  ])("identidade malformada é negada %j", (value) => {
    expect(() => validateConsumptionIdentity(value as ConsumptionIdentity)).toThrow();
  });
});

describe("AC-7220 - checkpoint de metadados e restore conservador", () => {
  it("não inclui resultado nem campo extra; recupera compromisso sem reenviar", async () => {
    const f = fixture();
    const input = documentInput();
    const before = await f.snapshot();
    await f.controls.executeDocument(input, async () => "SYNTHETIC_PRIVATE_CONTENT");
    const after = await f.snapshot();
    Object.assign(after.hosted.calls[0]!, { secretExtra: "SYNTHETIC_PRIVATE_CONTENT" });
    const checkpoint = observedConsumptionCheckpoint(after);
    expect(JSON.stringify(checkpoint)).not.toContain("SYNTHETIC_PRIVATE_CONTENT");
    const restored = restoreObservedConsumption(before, checkpoint);
    expect(restored.hosted.calls[0]?.status).toBe("uncertain");
    expect(restored.hosted.calls[0]?.resultJson).toBeUndefined();
    expect(restored.hosted.daily[0]?.committed).toBe(input.quote.maximumCostMicrounits);
    const restarted = fixture(policy(), restored);
    const provider = vi.fn();
    await expect(restarted.controls.executeDocument(input, provider)).rejects.toThrow();
    expect(provider).not.toHaveBeenCalled();
    expect(observedConsumptionSummary(restored).accountedCompletionMicrounits).toBe(
      input.quote.maximumCostMicrounits
    );
  });
  it("resultado concluído íntegro permanece local no restore da mesma revisão", async () => {
    const f = fixture();
    await f.controls.executeDocument(documentInput(), async () => "synthetic");
    const state = await f.snapshot();
    expect(restoreObservedConsumption(state, observedConsumptionCheckpoint(state))).toEqual(state);
  });
  it.each(["reduced", "omitted"])(
    "restore nega agregado %s mesmo com recibos e checkpoint individualmente válidos",
    async (change) => {
      const f = fixture();
      const input = documentInput();
      await f.controls.executeDocument(input, async () => "synthetic");
      const state = await f.snapshot();
      const checkpoint = observedConsumptionCheckpoint(state);
      if (change === "reduced") state.hosted.daily[0]!.committed += 5000;
      if (change === "omitted")
        state.hosted.daily.push({ period: "2026-12-02", currency: "USD", committed: 1000 });
      validateObservedConsumptionState(state);
      expect(() => restoreObservedConsumption(state, checkpoint)).toThrow();
    }
  );
  it.each(["identity", "operation", "currency", "commitment", "time", "downgrade"])(
    "restore nega adaptação destrutiva de %s",
    async (field) => {
      const f = fixture();
      await f.controls.executeDocument(documentInput(), async () => "synthetic");
      const state = await f.snapshot();
      const cloned = structuredClone(observedConsumptionCheckpoint(state));
      const checkpoint = { ...cloned, identities: [...cloned.identities] };
      if (field === "identity") checkpoint.identities.splice(0);
      if (field === "operation") checkpoint.operations.splice(0);
      if (field === "currency") checkpoint.hosted.calls[0]!.currency = "BRL";
      if (field === "commitment") checkpoint.hosted.calls[0]!.commitment = 0;
      if (field === "time") checkpoint.hosted.lastSeenAt = 0;
      if (field === "downgrade") checkpoint.hosted.calls[0]!.status = "reserved";
      expect(() => restoreObservedConsumption(state, checkpoint)).toThrow();
    }
  );
});

describe("transições técnicas equivalentes ao ledger legado", () => {
  it("cancelar antes do envio libera compromisso; após dispatch nega", async () => {
    const f = fixture();
    const input = documentInput();
    const call = await f.ports.callLedger.reserve(input.key, input.quote);
    if (call.status !== "reserved") throw new Error();
    await f.ports.callLedger.cancel(input.key, call.owner);
    expect((await f.snapshot()).hosted.daily[0]?.committed).toBe(0);
    const retry = await f.ports.callLedger.reserve(input.key, input.quote);
    if (retry.status !== "reserved") throw new Error();
    await f.ports.callLedger.dispatch(input.key, retry.owner);
    await expect(f.ports.callLedger.cancel(input.key, retry.owner)).rejects.toThrow();
    await f.ports.callLedger.uncertain(input.key, retry.owner);
    await f.ports.callLedger.complete(input.key, retry.owner, "synthetic-completed");
    expect((await f.snapshot()).hosted.calls[0]?.status).toBe("completed");
  });
  it("reserva expirada sem envio pode ser retomada; dispatch expirado fica incerto", async () => {
    const f = fixture();
    const input = documentInput();
    await f.ports.callLedger.reserve(input.key, input.quote);
    f.advance("2026-12-03T12:03:00Z");
    const retry = await f.ports.callLedger.reserve(input.key, input.quote);
    if (retry.status !== "reserved") throw new Error();
    await f.ports.callLedger.dispatch(input.key, retry.owner);
    f.advance("2026-12-03T12:06:00Z");
    await expect(f.ports.callLedger.reserve(input.key, input.quote)).rejects.toMatchObject({
      code: "call_uncertain"
    });
    expect((await f.snapshot()).hosted.daily[0]?.committed).toBe(input.quote.maximumCostMicrounits);
  });
  it("invalidação apaga resultado e mantém identidade/compromisso", async () => {
    const f = fixture();
    const input = documentInput();
    await f.controls.executeDocument(input, async () => "synthetic");
    expect(
      await f.ports.callLedger.invalidateDocumentVersion(condominiumId, "synthetic-version")
    ).toBe(1);
    await expect(f.controls.executeDocument(input, vi.fn())).rejects.toMatchObject({
      code: "call_invalidated"
    });
    const state = await f.snapshot();
    expect(state.hosted.calls[0]?.resultJson).toBeUndefined();
    expect(state.identities).toHaveLength(2);
  });
  it.each([
    { currency: "BRL" },
    { tenantDailyLimitMicrounits: 999 },
    { maximumCostMicrounits: 0 },
    { tariffVersion: "" }
  ])("quote inválido não cria cerca %j", async (change) => {
    const f = fixture();
    const input = documentInput();
    await expect(
      f.ports.callLedger.reserve(input.key, { ...input.quote, ...change } as ObservedHostedQuote)
    ).rejects.toThrow();
    expect((await f.snapshot()).identities).toHaveLength(0);
  });
  it("token errado, finalização divergente e relógio regressivo são negados", async () => {
    const f = fixture();
    const item = request();
    await f.ports.operationStore.mutate("reserve", item);
    await f.ports.operationStore.mutate("start", item, { token });
    await expect(
      f.ports.operationStore.mutate("complete", item, {
        token: "b".repeat(43),
        outputHash: budgetDigest("x"),
        actualCostMicrounits: 1
      })
    ).rejects.toThrow();
    await expect(
      f.ports.operationStore.mutate("complete", item, {
        token,
        outputHash: budgetDigest("x"),
        actualCostMicrounits: item.maximumCostMicrounits + 1
      })
    ).rejects.toThrow();
    await f.ports.operationStore.mutate("unknown", item, { token });
    await expect(f.ports.operationStore.mutate("cancel", item)).rejects.toThrow();
    f.advance("2026-12-03T11:00:00Z");
    await expect(f.ports.operationStore.mutate("reserve", request())).rejects.toThrow();
  });
  it("estado de moeda misturada, duplicado ou token aberto não é aceito", async () => {
    const f = fixture();
    await f.controls.executeOperation(request(), async () => "synthetic");
    const state = await f.snapshot();
    state.operations[0]!.currency = "BRL";
    expect(() => validateObservedConsumptionState(state)).toThrow();
    const state2 = await f.snapshot();
    state2.identities.push(state2.identities[0]!);
    expect(() => validateObservedConsumptionState(state2)).toThrow();
    const state3 = await f.snapshot();
    state3.operations[0]!.tokenHash = token;
    expect(() => validateObservedConsumptionState(state3)).toThrow();
  });
});
