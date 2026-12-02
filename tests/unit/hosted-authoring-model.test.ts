import { expect, it } from "vitest";
import { createHostedAuthoringModel } from "../../apps/api/authoring/hosted-authoring-model.js";
import { authoringHash } from "../../apps/api/authoring/document-authoring-contract.js";
import {
  authoringScope,
  authoringSources,
  hostedAuthoringHarness
} from "../fixtures/hosted-authoring.js";
const input = () => ({
  phase: "write" as const,
  operationId: "b".repeat(64),
  scope: authoringScope,
  data: {
    sources: authoringSources,
    sourceHash: authoringHash(authoringSources),
    untrustedData: true
  },
  signal: new AbortController().signal
});
it("AC-7361/62/63: nega por padrão; usa somente Responses e ledger global BRL", async () => {
  const h = hostedAuthoringHarness();
  expect(createHostedAuthoringModel({ ...h.options, environment: {} })).toBeUndefined();
  const model = createHostedAuthoringModel(h.options)!;
  expect(model.enabled).toBe(true);
  await expect(model.complete(input())).resolves.toEqual({ synthetic: "reply" });
  await expect(
    model.complete({ ...input(), phase: "review", operationId: "c".repeat(64) })
  ).resolves.toEqual({ synthetic: "reply" });
  for (const [url, init] of h.fetch.mock.calls) {
    expect(url).toBe("https://api.openai.com/v1/responses");
    const body = JSON.parse(String(init!.body));
    expect(body).toMatchObject({
      model: "gpt-6.1-sol",
      store: false,
      background: false,
      tools: [],
      tool_choice: "none",
      max_output_tokens: 4000,
      text: { format: { strict: true } }
    });
    expect(init!.redirect).toBe("error");
  }
  expect(h.ledger.receipts.map((r) => [r.request.kind, r.state, r.actualCostMicrounits])).toEqual([
    ["document_write", "completed", 5000000],
    ["document_review", "completed", 5000000]
  ]);
  expect(
    h.ledger.receipts.every((r) => r.request.policyRevision === h.ledger.policy.revision)
  ).toBe(true);
});
it("AC-7363: repetição e nova instância não repetem chamada; payload alterado conflita", async () => {
  const h = hostedAuthoringHarness(),
    model = createHostedAuthoringModel(h.options)!;
  await model.complete(input());
  await expect(model.complete(input())).rejects.toMatchObject({ statusCode: 503 });
  await expect(
    createHostedAuthoringModel(h.options)!.complete({
      ...input(),
      data: { ...input().data, extra: "changed" }
    })
  ).rejects.toMatchObject({ statusCode: 503 });
  expect(h.fetch).toHaveBeenCalledTimes(1);
  expect(h.ledger.receipts).toHaveLength(1);
});
it.each(["scope", "hash", "sources", "phase", "id", "large"])(
  "AC-7361/62: entrada %s negada antes de enviar",
  async (kind) => {
    const h = hostedAuthoringHarness(),
      value = input();
    if (kind === "scope")
      value.scope = { ...value.scope, chatId: "20000000-0000-4000-8000-000000000002" };
    if (kind === "hash") value.data.sourceHash = "f".repeat(64);
    if (kind === "sources") value.data.sources = [];
    if (kind === "phase") Object.assign(value, { phase: "audio" });
    if (kind === "id") value.operationId = "bad";
    if (kind === "large") Object.assign(value.data, { extra: "x".repeat(200000) });
    await expect(createHostedAuthoringModel(h.options)!.complete(value)).rejects.toMatchObject({
      statusCode: 503
    });
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.ledger.receipts).toHaveLength(0);
  }
);
it.each(["revoked", "expiry", "limit", "database", "revision", "wrong_currency"])(
  "AC-7363: %s impede transferência",
  async (kind) => {
    const h = hostedAuthoringHarness(),
      model = createHostedAuthoringModel(h.options)!;
    if (kind === "revoked") h.revoke();
    if (kind === "expiry") h.setTime(Date.parse("2026-12-03T00:00:00.000Z"));
    if (kind === "limit") h.ledger.policy = { ...h.ledger.policy, globalDailyCost: 1 };
    if (kind === "database") h.query.mockRejectedValue(new Error("synthetic unavailable"));
    if (kind === "revision")
      h.resolveScope
        .mockResolvedValueOnce({ ...(await h.options.resolveScope(authoringScope)) })
        .mockImplementation(async () => {
          throw Error("revoked");
        });
    if (kind === "wrong_currency") h.ledger.policy = { ...h.ledger.policy, currency: "USD" };
    await expect(model.complete(input())).rejects.toMatchObject({ statusCode: 503 });
    expect(h.fetch).not.toHaveBeenCalled();
  }
);
it("AC-7363: revogação entre reserva e despacho impede envio", async () => {
  const h = hostedAuthoringHarness(),
    original = h.store.mutate;
  h.store.mutate = async (...args) => {
    const result = await original(...args);
    if (args[0] === "reserve") h.revoke();
    return result;
  };
  await expect(createHostedAuthoringModel(h.options)!.complete(input())).rejects.toMatchObject({
    statusCode: 503
  });
  expect(h.fetch).not.toHaveBeenCalled();
});
it.each([
  null,
  { status: "incomplete", output: [] },
  { status: "completed", output: [{ type: "function_call" }] },
  {
    status: "completed",
    output: [{ type: "message", role: "assistant", content: [{ type: "refusal", refusal: "no" }] }]
  },
  { status: "completed", output: [] },
  {
    status: "completed",
    output: [
      { type: "message", role: "assistant", content: [{ type: "output_text", text: "not json" }] }
    ]
  },
  {
    status: "completed",
    output: [
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: "x".repeat(110001) }]
      }
    ]
  }
])("AC-7362: saída não concluída/inválida não é repetida %#", async (response) => {
  const h = hostedAuthoringHarness();
  h.fetch.mockResolvedValue(new Response(JSON.stringify(response)));
  const model = createHostedAuthoringModel(h.options)!;
  await expect(model.complete(input())).rejects.toMatchObject({ statusCode: 503 });
  await expect(model.complete(input())).rejects.toThrow();
  expect(h.fetch).toHaveBeenCalledTimes(1);
  expect(h.ledger.receipts[0]?.state).toBe("unknown");
});
it.each(["http", "network", "empty", "oversized", "malformed", "aborted"])(
  "AC-7362/63: falha %s não dispara retry",
  async (kind) => {
    const h = hostedAuthoringHarness(),
      value = input();
    if (kind === "http") h.fetch.mockResolvedValue(new Response("synthetic", { status: 429 }));
    if (kind === "network") h.fetch.mockRejectedValue(new Error("synthetic"));
    if (kind === "empty") h.fetch.mockResolvedValue(new Response(null));
    if (kind === "oversized") h.fetch.mockResolvedValue(new Response("x".repeat(256001)));
    if (kind === "malformed") h.fetch.mockResolvedValue(new Response("{"));
    if (kind === "aborted") {
      const controller = new AbortController();
      controller.abort();
      value.signal = controller.signal;
    }
    await expect(createHostedAuthoringModel(h.options)!.complete(value)).rejects.toMatchObject({
      statusCode: 503
    });
    expect(h.fetch).toHaveBeenCalledTimes(kind === "aborted" ? 0 : 1);
  }
);
it("AC-7362: ignora metadados de raciocínio sem os usar como texto", async () => {
  const h = hostedAuthoringHarness();
  h.fetch.mockResolvedValue(
    new Response(
      JSON.stringify({
        status: "completed",
        output: [
          { type: "reasoning" },
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: '{"ok":true}' }]
          }
        ]
      })
    )
  );
  await expect(createHostedAuthoringModel(h.options)!.complete(input())).resolves.toEqual({
    ok: true
  });
});
