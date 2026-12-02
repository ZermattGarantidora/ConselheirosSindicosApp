import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { createDocumentAuthoringService } from "../../apps/api/authoring/document-authoring.js";
import { createDocumentDraftService } from "../../apps/api/authoring/document-drafts.js";
import { createInMemoryConversationStore } from "../../apps/api/answers/conversation-store.js";
import { createHostedAuthoringModel } from "../../apps/api/authoring/hosted-authoring-model.js";
import { extractPdfTextByPage } from "../../apps/api/documents/extract-pdf-text.js";
import {
  authoringContext,
  authoringScope,
  authoringSources,
  hostedAuthoringHarness
} from "../fixtures/hosted-authoring.js";
import { syntheticDocumentPlan, approvedDocumentReview } from "../fixtures/document-authoring.js";
import type {
  DocumentAuthoringRequest,
  DocumentAuthoringSource,
  DocumentProposalPlan
} from "../../apps/shared/document-proposal.js";
it("AC-7364: transporte simulado percorre redação/conferência, aceite, edição e PDF; nova instância lê sem modelo", async () => {
  const h = hostedAuthoringHarness(),
    store = createInMemoryConversationStore(),
    id = randomUUID();
  const catalog = { listAuthorized: async () => [] };
  h.fetch.mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init!.body));
    const data = JSON.parse(body.input[1].content) as {
      request: DocumentAuthoringRequest;
      sources: DocumentAuthoringSource[];
      plan: DocumentProposalPlan;
    };
    const result = body.text.format.name.endsWith("write")
      ? syntheticDocumentPlan(data.request, data.sources)
      : approvedDocumentReview(data.plan, data.sources);
    return new Response(
      JSON.stringify({
        status: "completed",
        output: [
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: JSON.stringify(result) }]
          }
        ]
      })
    );
  });
  function create(enabled: boolean) {
    const drafts = createDocumentDraftService({
      store,
      catalog,
      now: () => new Date(h.options.now()),
      authoringSource: (c, s, i) => service.reference(c, s, i)
    });
    const service: ReturnType<typeof createDocumentAuthoringService> =
      createDocumentAuthoringService({
        store,
        catalog,
        drafts,
        now: () => new Date(h.options.now()),
        authorize: async () => authoringContext,
        ...(enabled ? { model: createHostedAuthoringModel(h.options)! } : {})
      });
    return { service, drafts };
  }
  const request: DocumentAuthoringRequest = {
    title: "FICTÍCIO. Relato de ocorrência",
    documentKind: "Relato",
    operation: "create",
    request: "Organize o relato preservando a origem e a incerteza.",
    report: authoringSources[0]!.text,
    documentVersionIds: []
  };
  const first = create(true),
    proposal = await first.service.prepare(authoringContext, authoringScope, id, request);
  expect(h.fetch).toHaveBeenCalledTimes(2);
  expect(proposal.status).toBe("offered");
  const applied = await first.service.decide(
    authoringContext,
    authoringScope,
    id,
    proposal.hash,
    true
  );
  const draft = applied.draft!;
  await expect(
    first.drafts.download(authoringContext, authoringScope, id, draft.hash)
  ).rejects.toMatchObject({ statusCode: 409 });
  const edited = await first.drafts.propose(
    authoringContext,
    authoringScope,
    id,
    { ...draft, text: draft.text + "\nRascunho conferido pelo síndico." },
    draft.event
  );
  await expect(
    first.drafts.decide(authoringContext, authoringScope, id, edited.event, draft.hash, true, true)
  ).rejects.toMatchObject({ statusCode: 409 });
  const confirmed = await first.drafts.decide(
    authoringContext,
    authoringScope,
    id,
    edited.event,
    edited.hash,
    true,
    true
  );
  const pdf = await first.drafts.download(authoringContext, authoringScope, id, confirmed.hash);
  const text = (await extractPdfTextByPage(pdf)).map((p) => p.extractedText).join(" ");
  expect(text).toContain("Rascunho conferido");
  expect(text).toContain("Origem: proposta documental");
  const fresh = create(false);
  expect((await fresh.service.prepare(authoringContext, authoringScope, id, request)).hash).toBe(
    proposal.hash
  );
  expect(await fresh.drafts.download(authoringContext, authoringScope, id, confirmed.hash)).toEqual(
    pdf
  );
  expect(h.fetch).toHaveBeenCalledTimes(2);
  await expect(
    fresh.drafts.download(
      authoringContext,
      { ...authoringScope, chatId: randomUUID() },
      id,
      confirmed.hash
    )
  ).rejects.toMatchObject({ statusCode: 404 });
  await expect(
    fresh.drafts.download(
      { ...authoringContext, userId: authoringScope.chatId as typeof authoringContext.userId },
      authoringScope,
      id,
      confirmed.hash
    )
  ).rejects.toMatchObject({ statusCode: 403 });
  expect(h.ledger.receipts).toHaveLength(2);
});
