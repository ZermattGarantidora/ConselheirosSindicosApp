import { randomUUID } from "node:crypto";
import { isFeedbackClassification } from "./answer-persistence.js";
import {
  conversationHash,
  ConversationStoreError,
  type ConversationScope,
  type ConversationStore
} from "./conversation-store.js";
import { maximumReportLength, type SavedMessageFeedback } from "../../shared/message-feedback.js";

export type FeedbackWrite = Readonly<{
  entryId: string;
  messageId: string;
  classification: SavedMessageFeedback["classification"];
  comment: string | null;
  requestId: string;
}>;
export type StoredMessageFeedback = SavedMessageFeedback &
  Readonly<{
    userId: string;
    recipientId: string | null;
    recipientIds?: readonly string[];
    summaryRecipients?: readonly string[];
    requestId: string;
    inputHash: string;
  }>;
export type RatingSummary = Record<SavedMessageFeedback["classification"], number>;
export interface MessageFeedbackStore {
  readonly durable: boolean;
  save(scope: ConversationScope, value: StoredMessageFeedback): Promise<StoredMessageFeedback>;
  latest(
    scope: ConversationScope,
    entryId: string,
    messageId: string
  ): Promise<StoredMessageFeedback | undefined>;
  summary(userId: string): Promise<RatingSummary>;
  inbox(userId: string, before?: string): Promise<readonly StoredMessageFeedback[]>;
}

/** UUID do servidor; uma lista ambígua nunca escolhe a primeira conta. */
export function feedbackRecipient(
  environment: Readonly<Record<string, string | undefined>>
): string | undefined {
  const configured = environment.FEEDBACK_REVIEWER_USER_ID ?? environment.ADMIN_USER_IDS;
  const ids =
    configured
      ?.split(",")
      .map((id) => id.trim())
      .filter(Boolean) ?? [];
  return ids.length === 1 &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(ids[0]!)
    ? ids[0]!.toLowerCase()
    : undefined;
}

/** Lista explícita; nenhum item inválido pode ampliar o acesso parcialmente. */
export function normalizeFeedbackReviewers(value: unknown): readonly string[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > 20 ||
    value.some(
      (id) =>
        typeof id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
          id.trim()
        )
    )
  )
    return [];
  return [...new Set((value as string[]).map((id) => id.trim().toLowerCase()))].sort();
}

export function feedbackReviewers(
  environment: Readonly<Record<string, string | undefined>>
): readonly string[] {
  const configured = environment.FEEDBACK_REVIEWER_USER_IDS;
  if (configured !== undefined) return normalizeFeedbackReviewers(configured.split(","));
  const recipient = feedbackRecipient(environment);
  return recipient === undefined ? [] : [recipient];
}

export function validateMessageFeedback(input: FeedbackWrite): void {
  if (
    !isFeedbackClassification(input.classification) ||
    String(input.classification) === "outdated" ||
    !/^[0-9a-f-]{36}$/iu.test(input.entryId) ||
    typeof input.messageId !== "string" ||
    !input.messageId.trim() ||
    input.messageId.length > 200 ||
    !/^[0-9a-f-]{36}$/iu.test(input.requestId) ||
    (input.classification === "correct"
      ? input.comment !== null
      : typeof input.comment !== "string" ||
        !input.comment.trim() ||
        input.comment.trim().length > maximumReportLength)
  )
    throw new ConversationStoreError(
      400,
      "Informe a avaliação e um relato de até 500 caracteres quando necessário."
    );
}

export function publicMessageFeedback(value: StoredMessageFeedback): SavedMessageFeedback {
  const { feedbackId, entryId, messageId, classification, comment, createdAt } = value;
  return { feedbackId, entryId, messageId, classification, comment, createdAt };
}

export function createMessageFeedbackService(options: {
  journal: ConversationStore;
  store: MessageFeedbackStore;
  recipientId?: string;
  recipientIds?: readonly string[];
  now?: () => Date;
}) {
  const recipients =
    options.recipientIds === undefined
      ? options.recipientId
        ? [options.recipientId]
        : []
      : normalizeFeedbackReviewers(options.recipientIds);
  async function check(
    scope: ConversationScope,
    entryId: string,
    messageId: string,
    answerId?: string
  ) {
    const entry = await options.journal.getEntry(scope, entryId);
    const message = entry?.messages.find(
      (message) => message.id === messageId && message.role === "assistant"
    );
    if (
      !message ||
      (answerId !== undefined && (message.id !== answerId || message.kind !== "question_answer"))
    )
      throw new ConversationStoreError(404, "Mensagem indisponível ou acesso não autorizado.");
  }
  return {
    enabled: recipients.length > 0,
    durable: options.store.durable,
    isReviewer: (userId: string) => recipients.includes(userId.toLowerCase()),
    async submit(scope: ConversationScope, input: FeedbackWrite, answerId?: string) {
      validateMessageFeedback(input);
      if (options.journal.durable !== options.store.durable) throw new ConversationStoreError(503);
      await check(scope, input.entryId, input.messageId, answerId);
      if (input.classification !== "correct" && recipients.length === 0)
        throw new ConversationStoreError(
          503,
          "O recebimento de relatos ainda não está configurado."
        );
      const normalized = { ...input, comment: input.comment?.trim() ?? null };
      const value: StoredMessageFeedback = {
        ...normalized,
        feedbackId: randomUUID(),
        userId: scope.userId,
        recipientId: input.classification === "correct" ? null : recipients[0]!,
        ...(options.recipientIds !== undefined && input.classification !== "correct"
          ? { recipientIds: recipients }
          : {}),
        ...(input.classification === "correct" ? { summaryRecipients: recipients } : {}),
        inputHash: conversationHash([
          input.entryId,
          input.messageId,
          input.classification,
          normalized.comment
        ]),
        createdAt: (options.now?.() ?? new Date()).toISOString()
      };
      return publicMessageFeedback(await options.store.save(scope, value));
    },
    async latest(scope: ConversationScope, entryId: string, messageId: string) {
      await check(scope, entryId, messageId);
      const value = await options.store.latest(scope, entryId, messageId);
      return value ? publicMessageFeedback(value) : null;
    },
    async inbox(userId: string, before?: string) {
      if (!this.isReviewer(userId)) throw new ConversationStoreError(403, "Acesso não autorizado.");
      if (before !== undefined && !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\|[0-9a-f-]{36}$/iu.test(before))
        throw new ConversationStoreError(400, "Cursor de relatos inválido.");
      const rows = await options.store.inbox(userId, before);
      const page = rows.slice(0, 50);
      const last = page.at(-1);
      return {
        summary: await options.store.summary(userId),
        reports: page.map(publicMessageFeedback),
        nextCursor: rows.length > 50 && last ? `${last.createdAt}|${last.feedbackId}` : null
      };
    }
  };
}

export function createInMemoryMessageFeedbackStore(): MessageFeedbackStore {
  const values: StoredMessageFeedback[] = [];
  return {
    durable: false,
    async save(scope, value) {
      const previous = values.find(
        (row) => row.userId === scope.userId && row.requestId === value.requestId
      );
      if (previous) {
        if (previous.inputHash !== value.inputHash)
          throw new ConversationStoreError(
            409,
            "Esta tentativa já foi usada para outra avaliação."
          );
        return structuredClone(previous);
      }
      values.push(structuredClone(value));
      return structuredClone(value);
    },
    async latest(scope, entryId, messageId) {
      return structuredClone(
        values.findLast(
          (row) =>
            row.userId === scope.userId && row.entryId === entryId && row.messageId === messageId
        )
      );
    },
    async summary(userId) {
      const latest = new Map<string, StoredMessageFeedback>();
      for (const row of values)
        latest.set(JSON.stringify([row.userId, row.entryId, row.messageId]), row);
      const counts = { correct: 0, incomplete: 0, incorrect: 0 };
      for (const row of latest.values()) {
        const recipients =
          row.summaryRecipients ?? row.recipientIds ?? (row.recipientId ? [row.recipientId] : []);
        if (recipients.includes(userId)) counts[row.classification]++;
      }
      return counts;
    },
    async inbox(userId, before) {
      return structuredClone(
        values
          .filter(
            (row) =>
              (row.recipientIds ?? (row.recipientId ? [row.recipientId] : [])).includes(userId) &&
              (!before || `${row.createdAt}|${row.feedbackId}` < before)
          )
          .sort(
            (a, b) =>
              b.createdAt.localeCompare(a.createdAt) || b.feedbackId.localeCompare(a.feedbackId)
          )
          .slice(0, 51)
      );
    }
  };
}
