import { describe, expect, it } from "vitest";
import {
  createTransactionalHostedCallLedger,
  validateHostedCallState,
  type HostedCallLedgerState,
  type HostedCallBudget
} from "../../apps/api/documents/hosted-call-ledger.js";
const now = Date.UTC(2026, 10, 30);
const budget = (currency: "USD" | "BRL"): HostedCallBudget => ({
  currency,
  tariffVersion: "synthetic",
  maximumCostMicrounits: 10,
  tenantDailyLimitMicrounits: 10,
  globalDailyLimitMicrounits: 10
});
const key = (digit: string) => ({
  condominiumId: "synthetic-tenant",
  requestHash: digit.repeat(64),
  policyRevision: "synthetic-only",
  documentVersionIds: [digit]
});
function setup() {
  const state: HostedCallLedgerState = { version: 1, lastSeenAt: 0, calls: [], daily: [] };
  let time = now;
  const ledger = createTransactionalHostedCallLedger(async (_key, change) => {
    const copy = structuredClone(state);
    const result = change(copy, time);
    validateHostedCallState(copy);
    Object.assign(state, copy);
    return result;
  });
  return {
    state,
    ledger,
    advance: () => {
      time += 180000;
    }
  };
}
describe("Spec 079 — ledger em reais sem conversão", () => {
  it("separa tetos do mesmo dia e impede reuso de chave sob outra moeda", async () => {
    const { state, ledger } = setup();
    const usd = await ledger.reserve(key("a"), budget("USD"));
    expect(usd.status).toBe("reserved");
    if (usd.status !== "reserved") throw new Error();
    await ledger.dispatch(key("a"), usd.owner);
    await ledger.complete(key("a"), usd.owner, { text: "fictício" });
    await ledger.reserve(key("b"), budget("BRL"));
    expect(state.daily.map((d) => [d.currency, d.committed])).toEqual([
      ["USD", 10],
      ["BRL", 10]
    ]);
    await expect(ledger.reserve(key("c"), budget("BRL"))).rejects.toMatchObject({
      code: "budget_exceeded"
    });
    await expect(ledger.reserve(key("a"), budget("BRL"))).rejects.toMatchObject({
      code: "call_policy_conflict"
    });
    expect(await ledger.reserve(key("a"), budget("USD"))).toEqual({
      status: "completed",
      value: { text: "fictício" }
    });
  });
  it("preserva o dia legado como USD e ajusta somente a moeda cancelada ou expirada", async () => {
    const { state, ledger, advance } = setup();
    const usd = await ledger.reserve(key("a"), budget("USD"));
    delete state.daily[0]!.currency;
    const brl = await ledger.reserve(key("b"), budget("BRL"));
    if (usd.status !== "reserved" || brl.status !== "reserved") throw new Error();
    await ledger.cancel(key("b"), brl.owner);
    expect(state.daily.map((d) => d.committed)).toEqual([10, 0]);
    await expect(ledger.reserve(key("b"), budget("USD"))).rejects.toMatchObject({
      code: "call_policy_conflict"
    });
    advance();
    await ledger.reserve(key("a"), budget("USD"));
    expect(state.daily.map((d) => d.committed)).toEqual([10, 0]);
    validateHostedCallState(state);
  });
  it("nega estado misturado, total inconsistente, moeda desconhecida e duplicata legada", async () => {
    const { state, ledger } = setup();
    await ledger.reserve(key("a"), budget("USD"));
    for (const alter of [
      (s: HostedCallLedgerState) => {
        const legacy = { ...s.daily[0]! };
        delete legacy.currency;
        s.daily.push(legacy);
      },
      (s: HostedCallLedgerState) => {
        s.daily[0]!.currency = "BRL";
      },
      (s: HostedCallLedgerState) => {
        s.daily[0]!.committed = 0;
      },
      (s: HostedCallLedgerState) => {
        (s.daily[0] as { currency: string }).currency = "EUR";
      },
      (s: HostedCallLedgerState) => {
        (s.calls[0] as { currency: string }).currency = "EUR";
      }
    ]) {
      const copy = structuredClone(state);
      alter(copy);
      expect(() => validateHostedCallState(copy)).toThrow();
    }
  });
  it("invalidação de reserva cancelada preserva o fence e não reduz outra moeda", async () => {
    const { state, ledger } = setup();
    const usd = await ledger.reserve(key("a"), budget("USD"));
    const brl = await ledger.reserve(key("b"), budget("BRL"));
    if (usd.status !== "reserved" || brl.status !== "reserved") throw new Error();
    await ledger.cancel(key("b"), brl.owner);
    expect(await ledger.invalidateDocumentVersion("synthetic-tenant", "b")).toBe(1);
    expect(state.daily.map((d) => d.committed)).toEqual([10, 0]);
    validateHostedCallState(state);
  });
});
