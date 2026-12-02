export const supportMessageLimit = 2000;
export type SupportThread = Readonly<{
  id: string;
  participantId: string;
  condominiumId: string;
  recipientId: string | null;
  recipientIds?: readonly string[];
  createdAt: string;
}>;
export type SupportMessage = Readonly<{
  id: string;
  threadId: string;
  sender: "participant" | "support";
  text: string;
  createdAt: string;
}>;
export type SupportPage<T> = Readonly<{ items: readonly T[]; nextCursor: string | null }>;
