import { randomUUID } from "node:crypto";
import {
  createInMemoryConversationStore,
  conversationHash,
  type ConversationScope
} from "../../apps/api/answers/conversation-store.js";
import { createInMemoryMessageFeedbackStore } from "../../apps/api/answers/message-feedback.js";
import { createInMemoryChatRepository } from "../../apps/api/chats/chat-repository.js";
import {
  createUserId,
  resolveAuthorizedCondominiumContext
} from "../../apps/api/identity/authorized-condominium-context.js";
import { createDevelopmentIdentityRepository } from "../../apps/api/identity/development-identity-repository.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import { createApi } from "../../apps/api/app/create-api.js";

export const syntheticReviewer = "99999999-9999-4999-8999-999999999999";
export async function messageFeedbackHarness() {
  const journal = createInMemoryConversationStore(),
    feedback = createInMemoryMessageFeedbackStore();
  const memberships = createDevelopmentIdentityRepository(),
    chats = createInMemoryChatRepository();
  const userId = createUserId("sindico-demo"),
    chatId = randomUUID();
  const context = await resolveAuthorizedCondominiumContext(memberships, {
    userId,
    condominiumId: createCondominiumId("alameda"),
    now: new Date()
  });
  await chats.create(context, { id: chatId, title: "FICTÍCIO. Relatos" });
  const scope: ConversationScope = { kind: "chat", userId, condominiumId: "alameda", chatId };
  const entries = await Promise.all(
    (["setup", "question_answer", "document_summary", "document_status"] as const).map(
      (kind, index) => {
        const id = randomUUID();
        return journal.append(scope, {
          id,
          requestKey: randomUUID(),
          inputHash: conversationHash(id),
          createdAt: `2026-12-01T12:00:0${index}.000Z`,
          messages: [
            { id: `${id}:user`, role: "user", kind, text: "FICTÍCIO. Pergunta privada sintética." },
            {
              id: kind === "question_answer" ? id : `${id}:assistant`,
              role: "assistant",
              kind,
              text: "FICTÍCIO. Mensagem privada sintética."
            }
          ],
          response: {},
          metadata: { source: "server" }
        });
      }
    )
  );
  let revoked = false;
  const app = createApi({
    membershipRepository: {
      findMembership: (input) =>
        revoked ? Promise.resolve(undefined) : memberships.findMembership(input)
    },
    chatRepository: chats,
    conversationStore: journal,
    messageFeedbackStore: feedback,
    feedbackReviewerUserId: syntheticReviewer,
    syntheticFeedbackReview: true
  });
  return {
    app,
    journal,
    feedback,
    memberships,
    chats,
    context,
    scope,
    entries,
    revoke: () => {
      revoked = true;
    }
  };
}
