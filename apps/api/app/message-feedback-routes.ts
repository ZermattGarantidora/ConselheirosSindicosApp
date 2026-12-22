import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { chatIdPattern, type ChatRepository } from "../chats/chat-repository.js";
import { createCondominiumId } from "../core/condominium-scope.js";
import {
  AccessDeniedError,
  resolveAuthorizedCondominiumContext,
  type MembershipRepository,
  type UserId
} from "../identity/authorized-condominium-context.js";
import { ConversationStoreError, type ConversationScope } from "../answers/conversation-store.js";
import type { createMessageFeedbackService, FeedbackWrite } from "../answers/message-feedback.js";

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
export function registerMessageFeedbackRoutes(
  app: FastifyInstance,
  options: {
    service: ReturnType<typeof createMessageFeedbackService>;
    user(request: FastifyRequest): UserId | undefined;
    memberships: MembershipRepository;
    permitsCondominium(request: FastifyRequest, condominiumId: string): boolean;
    chats: ChatRepository;
    now(): Date;
  }
) {
  async function scopeFor(request: FastifyRequest, raw: unknown): Promise<ConversationScope> {
    const userId = options.user(request);
    if (!userId) throw new ConversationStoreError(401, "Sessão não autenticada.");
    const scope = object(raw);
    if (
      scope.kind === "setup" &&
      typeof scope.setupSessionId === "string" &&
      chatIdPattern.test(scope.setupSessionId)
    )
      return { kind: "setup", userId, setupSessionId: scope.setupSessionId };
    if (
      scope.kind !== "chat" ||
      typeof scope.condominiumId !== "string" ||
      typeof scope.chatId !== "string" ||
      !chatIdPattern.test(scope.chatId)
    )
      throw new ConversationStoreError(400, "Referência de mensagem inválida.");
    if (!options.permitsCondominium(request, scope.condominiumId)) throw new AccessDeniedError();
    const context = await resolveAuthorizedCondominiumContext(options.memberships, {
      userId,
      condominiumId: createCondominiumId(scope.condominiumId),
      now: options.now()
    });
    if (
      !context.permissions.includes("document:read") ||
      !(await options.chats.find(context, scope.chatId))
    )
      throw new ConversationStoreError(404);
    return { kind: "chat", userId, condominiumId: context.condominiumId, chatId: scope.chatId };
  }
  function failure(reply: FastifyReply, error: unknown) {
    const status =
      error instanceof AccessDeniedError
        ? 403
        : error instanceof ConversationStoreError
          ? error.statusCode
          : 503;
    return reply.code(status).send({
      message:
        error instanceof ConversationStoreError && [400, 409, 503].includes(status)
          ? error.message
          : "Mensagem indisponível ou acesso não autorizado."
    });
  }
  async function submit(request: FastifyRequest, reply: FastifyReply, answerId?: string) {
    reply.header("cache-control", "no-store");
    try {
      const body = object(request.body),
        params = object(request.params);
      const scope = await scopeFor(request, body.scope);
      if (
        answerId !== undefined &&
        (scope.kind !== "chat" ||
          scope.condominiumId !== params.condominiumId ||
          body.messageId !== answerId)
      )
        throw new ConversationStoreError(404);
      const input = {
        entryId: body.entryId,
        classification: body.classification,
        requestId: body.requestId,
        messageId: answerId ?? params.messageId,
        comment: body.comment ?? null
      } as unknown as FeedbackWrite;
      const saved = await options.service.submit(scope, input, answerId);
      return reply.code(201).send({ ...saved, durable: options.service.durable });
    } catch (error) {
      return failure(reply, error);
    }
  }
  app.post("/v1/chat/messages/:messageId/feedback", (request, reply) => submit(request, reply));
  app.get("/v1/chat/messages/:messageId/feedback", async (request, reply) => {
    reply.header("cache-control", "no-store");
    try {
      const query = object(request.query),
        params = object(request.params);
      let rawScope: unknown;
      try {
        rawScope = typeof query.scope === "string" ? JSON.parse(query.scope) : undefined;
      } catch {
        throw new ConversationStoreError(400, "Referência de mensagem inválida.");
      }
      const scope = await scopeFor(request, rawScope);
      if (
        typeof query.entryId !== "string" ||
        !chatIdPattern.test(query.entryId) ||
        typeof params.messageId !== "string"
      )
        throw new ConversationStoreError(400);
      return { feedback: await options.service.latest(scope, query.entryId, params.messageId) };
    } catch (error) {
      return failure(reply, error);
    }
  });
  app.get("/v1/chat/feedback-capability", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const userId = options.user(request);
    if (!userId) return reply.code(401).send({ message: "Sessão não autenticada." });
    return {
      canReview: options.service.isReviewer(userId),
      reportsEnabled: options.service.enabled
    };
  });
  app.get("/v1/chat/feedback-inbox", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const userId = options.user(request);
    if (!userId) return reply.code(401).send({ message: "Sessão não autenticada." });
    try {
      const query = object(request.query);
      return await options.service.inbox(
        userId,
        typeof query.before === "string" ? query.before : undefined
      );
    } catch (error) {
      return failure(reply, error);
    }
  });
  return { submit };
}
