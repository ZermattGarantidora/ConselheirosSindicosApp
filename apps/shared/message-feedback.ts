import type { FeedbackClassification } from "../api/answers/answer-persistence.js";

export type MessageRating = Exclude<FeedbackClassification, "outdated">;
export const maximumReportLength = 500;
export type FeedbackScope =
  | Readonly<{ kind: "chat"; condominiumId: string; chatId: string }>
  | Readonly<{ kind: "setup"; setupSessionId: string }>;
export type FeedbackTarget = Readonly<{
  entryId: string;
  messageId: string;
  scope: FeedbackScope;
  answerId?: string;
}>;
export type SavedMessageFeedback = Readonly<{
  feedbackId: string;
  entryId: string;
  messageId: string;
  classification: MessageRating;
  comment: string | null;
  createdAt: string;
}>;
