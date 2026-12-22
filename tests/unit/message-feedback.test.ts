import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createMessageFeedbackService,
  feedbackRecipient,
  feedbackReviewers,
  normalizeFeedbackReviewers,
  validateMessageFeedback,
  type FeedbackWrite
} from "../../apps/api/answers/message-feedback.js";
import { createUserId } from "../../apps/api/identity/authorized-condominium-context.js";
import { messageFeedbackHarness, syntheticReviewer } from "../fixtures/message-feedback.js";

describe("avaliação do journal — Spec 082", () => {
  it("destinatário único explícito, sem inferir a primeira conta de uma lista", () => {
    expect(feedbackRecipient({})).toBeUndefined();
    expect(
      feedbackRecipient({ ADMIN_USER_IDS: `${syntheticReviewer},${randomUUID()}` })
    ).toBeUndefined();
    expect(feedbackRecipient({ ADMIN_USER_IDS: "email@example.test" })).toBeUndefined();
    expect(feedbackRecipient({ ADMIN_USER_IDS: syntheticReviewer })).toBe(syntheticReviewer);
    expect(
      feedbackRecipient({ ADMIN_USER_IDS: syntheticReviewer, FEEDBACK_REVIEWER_USER_ID: "" })
    ).toBeUndefined();
    expect(feedbackRecipient({ FEEDBACK_REVIEWER_USER_ID: syntheticReviewer.toUpperCase() })).toBe(
      syntheticReviewer
    );
  });

  it("AC-8211: lista explícita normaliza e nega a configuração inteira se inválida", () => {
    const other = randomUUID();
    expect(
      feedbackReviewers({
        FEEDBACK_REVIEWER_USER_IDS: ` ${syntheticReviewer.toUpperCase()},${other},${other} `
      })
    ).toEqual([syntheticReviewer, other].sort());
    expect(feedbackReviewers({ FEEDBACK_REVIEWER_USER_ID: syntheticReviewer })).toEqual([
      syntheticReviewer
    ]);
    expect(feedbackReviewers({})).toEqual([]);
    expect(feedbackReviewers({ ADMIN_USER_IDS: `${syntheticReviewer},${other}` })).toEqual([]);
    for (const ids of ["", "inválido", `${syntheticReviewer},`, Array(21).fill(other).join(",")]) {
      expect(
        feedbackReviewers({
          FEEDBACK_REVIEWER_USER_IDS: ids,
          FEEDBACK_REVIEWER_USER_ID: syntheticReviewer
        })
      ).toEqual([]);
    }
    for (const invalid of [null, undefined, {}, [12], []]) {
      expect(normalizeFeedbackReviewers(invalid)).toEqual([]);
    }
  });
  it("AC-8210/8212: seis destinatários, um recibo e replay sem ampliar o histórico", async () => {
    const h = await messageFeedbackHarness();
    try {
      const ids = Array.from({ length: 6 }, () => randomUUID());
      const service = createMessageFeedbackService({
        journal: h.journal,
        store: h.feedback,
        recipientIds: ids
      });
      const entry = h.entries[0]!;
      const input: FeedbackWrite = {
        entryId: entry.id,
        messageId: entry.messages[1]!.id,
        requestId: randomUUID(),
        classification: "incorrect",
        comment: "FICTÍCIO. Conferir a exceção."
      };
      const saved = await service.submit(h.scope, input);
      for (const id of ids) {
        expect(service.isReviewer(id)).toBe(true);
        expect((await service.inbox(id)).reports).toEqual([saved]);
      }
      for (const id of ids)
        expect((await service.inbox(id)).summary).toEqual({
          incorrect: 1,
          incomplete: 0,
          correct: 0
        });
      const partial = { ...input, classification: "incomplete" as const, requestId: randomUUID() };
      await service.submit(h.scope, partial);
      await service.submit(h.scope, partial);
      for (const id of ids)
        expect((await service.inbox(id)).summary).toEqual({
          incorrect: 0,
          incomplete: 1,
          correct: 0
        });
      const outsider = randomUUID();
      ids.push(outsider);
      expect(service.isReviewer(outsider)).toBe(false);
      await expect(service.inbox(outsider)).rejects.toMatchObject({ statusCode: 403 });
      const changed = createMessageFeedbackService({
        journal: h.journal,
        store: h.feedback,
        recipientIds: [outsider, ...ids.slice(1, 6)]
      });
      expect(await changed.submit(h.scope, input)).toEqual(saved);
      expect((await changed.inbox(outsider)).reports).toEqual([]);
      await expect(changed.inbox(ids[0]!)).rejects.toMatchObject({ statusCode: 403 });
      expect(await h.journal.getEntry(h.scope, entry.id)).toEqual(entry);
      const disabled = createMessageFeedbackService({
        journal: h.journal,
        store: h.feedback,
        recipientId: syntheticReviewer,
        recipientIds: []
      });
      expect(disabled.enabled).toBe(false);
      expect(disabled.isReviewer(syntheticReviewer)).toBe(false);
      await expect(disabled.submit(h.scope, input)).rejects.toMatchObject({ statusCode: 503 });
      await service.submit(h.scope, {
        ...input,
        requestId: randomUUID(),
        classification: "correct",
        comment: null
      });
      for (const id of ids.slice(0, 6)) {
        expect((await service.inbox(id)).reports).toHaveLength(2);
        expect((await service.inbox(id)).summary).toEqual({
          incorrect: 0,
          incomplete: 0,
          correct: 1
        });
      }
    } finally {
      await h.app.close();
    }
  });
  it.each([
    { classification: "outdated" },
    { classification: "fake" },
    { comment: "  " },
    { comment: "x".repeat(501) },
    { requestId: "" },
    { entryId: "fake" },
    { messageId: "" },
    { messageId: 12 },
    { messageId: "x".repeat(201) },
    { classification: "correct", comment: "comentário" },
    { classification: "incorrect", comment: null }
  ])("recusa entrada inválida %j", (patch) => {
    expect(() =>
      validateMessageFeedback({
        entryId: randomUUID(),
        messageId: "message",
        requestId: randomUUID(),
        classification: "incomplete",
        comment: "FICTÍCIO. Faltou um ponto.",
        ...patch
      } as FeedbackWrite)
    ).toThrow();
  });
  it("vincula mensagem antiga, normaliza, repete sem duplicar e não modifica o journal", async () => {
    const h = await messageFeedbackHarness();
    try {
      const service = createMessageFeedbackService({
        journal: h.journal,
        store: h.feedback,
        recipientId: syntheticReviewer
      });
      const entry = h.entries[0]!,
        input: FeedbackWrite = {
          entryId: entry.id,
          messageId: entry.messages[1]!.id,
          requestId: randomUUID(),
          classification: "incomplete",
          comment: "  FICTÍCIO. Falta explicar a exceção.  "
        };
      const saved = await service.submit(h.scope, input);
      expect(saved.comment).toBe(input.comment!.trim());
      expect(await service.submit(h.scope, input)).toEqual(saved);
      expect(await service.latest(h.scope, input.entryId, input.messageId)).toEqual(saved);
      expect(
        await service.latest(h.scope, h.entries[1]!.id, h.entries[1]!.messages[1]!.id)
      ).toBeNull();
      expect((await service.inbox(syntheticReviewer)).reports).toEqual([saved]);
      await expect(
        service.submit(h.scope, { ...input, comment: "FICTÍCIO. Diferente." })
      ).rejects.toMatchObject({ statusCode: 409 });
      expect(await h.journal.getEntry(h.scope, entry.id)).toEqual(entry);
      expect(Object.keys(saved).sort()).toEqual(
        ["feedbackId", "entryId", "messageId", "classification", "comment", "createdAt"].sort()
      );
    } finally {
      await h.app.close();
    }
  });
  it("Correto fica fora da caixa e destino ausente não confirma relato", async () => {
    const h = await messageFeedbackHarness();
    try {
      const service = createMessageFeedbackService({ journal: h.journal, store: h.feedback });
      const entry = h.entries[1]!,
        input: FeedbackWrite = {
          entryId: entry.id,
          messageId: entry.messages[1]!.id,
          requestId: randomUUID(),
          classification: "correct",
          comment: null
        };
      expect((await service.submit(h.scope, input, input.messageId)).classification).toBe(
        "correct"
      );
      expect(await h.feedback.inbox(syntheticReviewer)).toEqual([]);
      await expect(
        service.submit(h.scope, {
          ...input,
          requestId: randomUUID(),
          classification: "incorrect",
          comment: "FICTÍCIO. Erro."
        })
      ).rejects.toMatchObject({ statusCode: 503 });
      await expect(service.inbox(syntheticReviewer)).rejects.toMatchObject({ statusCode: 403 });
    } finally {
      await h.app.close();
    }
  });
  it("setup conserva referência após associação autorizada ao chat", async () => {
    const h = await messageFeedbackHarness();
    try {
      const session = await h.journal.beginSetup(h.scope.userId);
      const setup = { kind: "setup" as const, userId: h.scope.userId, setupSessionId: session };
      const entry = await h.journal.append(setup, {
        ...h.entries[0]!,
        id: randomUUID(),
        requestKey: randomUUID()
      });
      const service = createMessageFeedbackService({
        journal: h.journal,
        store: h.feedback,
        recipientId: syntheticReviewer
      });
      const saved = await service.submit(setup, {
        entryId: entry.id,
        messageId: entry.messages[1]!.id,
        requestId: randomUUID(),
        classification: "incomplete",
        comment: "FICTÍCIO. Cadastro incompleto."
      });
      await h.journal.bindSetup(
        h.scope.userId,
        session,
        h.scope as Extract<typeof h.scope, { kind: "chat" }>
      );
      expect(await service.latest(h.scope, entry.id, entry.messages[1]!.id)).toEqual(saved);
      await expect(
        service.latest(
          { ...h.scope, userId: createUserId("outra-conta") },
          entry.id,
          entry.messages[1]!.id
        )
      ).rejects.toMatchObject({ statusCode: 404 });
      await expect(service.latest(setup, entry.id, entry.messages[1]!.id)).rejects.toMatchObject({
        statusCode: 404
      });
    } finally {
      await h.app.close();
    }
  });
  it("pagina a recepção sem duplicação ou revelar outro destinatário", async () => {
    const h = await messageFeedbackHarness();
    try {
      let time = 0;
      const service = createMessageFeedbackService({
        journal: h.journal,
        store: h.feedback,
        recipientId: syntheticReviewer,
        now: () => new Date(1796126400000 + time++)
      });
      const entry = h.entries[0]!;
      for (let i = 0; i < 52; i++)
        await service.submit(h.scope, {
          entryId: entry.id,
          messageId: entry.messages[1]!.id,
          requestId: randomUUID(),
          classification: "incorrect",
          comment: `FICTÍCIO. Relato ${i}.`
        });
      const first = await service.inbox(syntheticReviewer),
        next = await service.inbox(syntheticReviewer, first.nextCursor!);
      expect(first.reports).toHaveLength(50);
      expect(next.reports).toHaveLength(2);
      expect(next.nextCursor).toBeNull();
      expect(new Set([...first.reports, ...next.reports].map((row) => row.feedbackId)).size).toBe(
        52
      );
      await expect(service.inbox("outra-conta")).rejects.toMatchObject({ statusCode: 403 });
      await expect(service.inbox(syntheticReviewer, "fake")).rejects.toMatchObject({
        statusCode: 400
      });
    } finally {
      await h.app.close();
    }
  });
});
