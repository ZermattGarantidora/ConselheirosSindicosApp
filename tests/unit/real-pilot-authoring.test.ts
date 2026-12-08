import { describe, it, expect, vi } from "vitest";
import { realPilotFixture } from "../fixtures/real-pilot.js";
import {
  observedFixtureNow,
  observedFixtureCondominium,
  observedFixtureUser
} from "../fixtures/observed-execution.js";
import { createSyntheticObservedConsumption } from "../../apps/api/security/observed-consumption.js";
import { createRealPilotAuthoringModel } from "../../apps/api/authoring/real-pilot-authoring-model.js";
import { authoringHash } from "../../apps/api/authoring/document-authoring-contract.js";
import {
  createUserId,
  type AuthorizedCondominiumContext
} from "../../apps/api/identity/authorized-condominium-context.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
function harness() {
  const f = realPilotFixture();
  let current = true;
  let time = observedFixtureNow;
  const ledger = createSyntheticObservedConsumption({
    confirmation: "synthetic-only",
    policy: f.input.consumptionPolicy,
    authorizeOperation: async () => true,
    now: () => new Date(time)
  });
  const context: AuthorizedCondominiumContext = {
    userId: createUserId(observedFixtureUser),
    condominiumId: createCondominiumId(observedFixtureCondominium),
    roleKey: "manager",
    membershipRevision: "synthetic",
    permissions: ["document:read", "document:upload"]
  };
  const sources = [
    {
      kind: "user_report",
      id: "user-report",
      title: "Relato FICTÍCIO",
      text: "FICTÍCIO. Aviso de manutenção."
    }
  ];
  const input = {
    phase: "write" as const,
    operationId: "b".repeat(64),
    scope: {
      kind: "chat" as const,
      userId: createUserId(observedFixtureUser),
      condominiumId: observedFixtureCondominium,
      chatId: "44444444-4444-4444-8444-444444444444"
    },
    data: { sources, sourceHash: authoringHash(sources) },
    signal: new AbortController().signal
  };
  const fetch = vi.fn<typeof globalThis.fetch>(
    async () =>
      new Response(
        JSON.stringify({
          status: "completed",
          output: [
            {
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: JSON.stringify({ synthetic: "draft" }) }]
            }
          ]
        })
      )
  );
  const resolveScope = vi.fn(async () => context),
    sourcesAreCurrent = vi.fn(async () => current),
    authorize = vi.fn(async () => current);
  const make = () =>
    createRealPilotAuthoringModel({
      configuration: f.configuration,
      apiKey: "synthetic-not-a-key",
      store: ledger.ports.operationStore,
      resolveScope,
      sourcesAreCurrent,
      authorize,
      fetch,
      now: () => time
    });
  return {
    ...f,
    ledger,
    input,
    fetch,
    make,
    resolveScope,
    sourcesAreCurrent,
    authorize,
    context,
    revoke: () => {
      current = false;
    },
    expire: () => {
      time = Date.parse(f.capabilities.expiresAt);
    }
  };
}
describe("Spec 088 — autoria real preparada", () => {
  it("AC-8805: write/review usam prompts existentes, USD explícito e transporte único por identidade", async () => {
    const h = harness();
    expect(await h.make().complete(h.input)).toEqual({ synthetic: "draft" });
    await expect(h.make().complete(h.input)).rejects.toMatchObject({ statusCode: 503 });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(await h.make().complete({ ...h.input, phase: "review" })).toEqual({
      synthetic: "draft"
    });
    const state = await h.ledger.snapshot();
    expect(
      state.operations.map((r) => [r.currency, r.request.kind, r.actualCostMicrounits])
    ).toEqual([
      ["USD", "document_write", 40],
      ["USD", "document_review", 50]
    ]);
    const payload = JSON.parse(String(h.fetch.mock.calls[0]![1]!.body));
    expect(payload).toMatchObject({
      model: "gpt-6.1-sol",
      store: false,
      background: false,
      tools: [],
      tool_choice: "none",
      max_output_tokens: 4000
    });
  });
  it.each(["hash", "scope", "source", "expiry", "revoke", "large", "id", "abort"])(
    "AC-8803/05: %s nega antes do transporte",
    async (kind) => {
      const h = harness();
      let input = h.input;
      if (kind === "hash")
        input = { ...input, data: { ...input.data, sourceHash: "a".repeat(64) } };
      if (kind === "scope")
        h.resolveScope.mockResolvedValue({
          ...h.context,
          membershipRevision: "changed",
          permissions: []
        });
      if (kind === "source") h.sourcesAreCurrent.mockResolvedValue(false);
      if (kind === "expiry") h.expire();
      if (kind === "revoke") h.revoke();
      if (kind === "large") Object.assign(input.data, { large: "x".repeat(250000) });
      if (kind === "id") input = { ...input, operationId: "bad" };
      if (kind === "abort") input = { ...input, signal: AbortSignal.abort() };
      await expect(h.make().complete(input)).rejects.toMatchObject({ statusCode: 503 });
      expect(h.fetch).not.toHaveBeenCalled();
    }
  );
  it("AC-8805: timeout depois de envio conserva unknown e não repete em nova instância", async () => {
    const h = harness();
    h.fetch.mockRejectedValue(Error("FICTÍCIO. Resultado desconhecido."));
    await expect(h.make().complete(h.input)).rejects.toMatchObject({ statusCode: 503 });
    await expect(h.make().complete(h.input)).rejects.toMatchObject({ statusCode: 503 });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect((await h.ledger.snapshot()).operations[0]?.state).toBe("unknown");
  });
  it("AC-8803/05: fonte revogada após envio impede entrega e preserva compromisso", async () => {
    const h = harness(),
      transport = h.fetch.getMockImplementation()!;
    h.fetch.mockImplementation(async (...args) => {
      const response = await transport(...args);
      h.revoke();
      return response;
    });
    await expect(h.make().complete(h.input)).rejects.toMatchObject({ statusCode: 503 });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect((await h.ledger.snapshot()).operations[0]?.state).toBe("unknown");
  });
});
