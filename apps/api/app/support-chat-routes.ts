import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { createCondominiumId } from "../core/condominium-scope.js";
import {
  AccessDeniedError,
  resolveAuthorizedCondominiumContext,
  type MembershipRepository,
  type UserId
} from "../identity/authorized-condominium-context.js";
import { SupportChatError, type createSupportChatService } from "../support/support-chat.js";

export function registerSupportChatRoutes(
  app: FastifyInstance,
  options: {
    service: ReturnType<typeof createSupportChatService>;
    user(request: FastifyRequest): UserId | undefined;
    memberships: MembershipRepository;
    now(): Date;
  }
) {
  const params = (request: FastifyRequest) => request.params as Record<string, string>;
  const query = (request: FastifyRequest) => request.query as Record<string, unknown>;
  function user(request: FastifyRequest) {
    const id = options.user(request);
    if (!id) throw new SupportChatError(401, "Sessão não autenticada.");
    return id;
  }
  async function context(request: FastifyRequest) {
    return resolveAuthorizedCondominiumContext(options.memberships, {
      userId: user(request),
      condominiumId: createCondominiumId(params(request).condominiumId!),
      now: options.now()
    });
  }
  async function handle(reply: FastifyReply, run: () => Promise<unknown>, status = 200) {
    reply.header("cache-control", "no-store");
    try {
      return reply.code(status).send(await run());
    } catch (error) {
      const code =
        error instanceof SupportChatError
          ? error.statusCode
          : error instanceof AccessDeniedError
            ? 403
            : 503;
      return reply.code(code).send({
        message:
          error instanceof SupportChatError
            ? error.message
            : "Atendimento indisponível ou acesso não autorizado."
      });
    }
  }
  app.get("/v1/support/capability", (request, reply) =>
    handle(reply, async () => options.service.capability(user(request)))
  );
  app.get("/v1/condominiums/:condominiumId/support", (request, reply) =>
    handle(reply, async () => options.service.history(await context(request), query(request).after))
  );
  app.post("/v1/condominiums/:condominiumId/support", (request, reply) =>
    handle(
      reply,
      async () => ({
        message: await options.service.send(await context(request), request.body),
        durable: options.service.durable
      }),
      201
    )
  );
  app.get("/v1/support/inbox", (request, reply) =>
    handle(reply, async () => options.service.inbox(user(request), query(request).before))
  );
  app.get("/v1/support/threads/:threadId", (request, reply) =>
    handle(reply, async () =>
      options.service.review(user(request), params(request).threadId, query(request).after)
    )
  );
  app.post("/v1/support/threads/:threadId", (request, reply) =>
    handle(
      reply,
      async () => ({
        message: await options.service.reply(user(request), params(request).threadId, request.body),
        durable: options.service.durable
      }),
      201
    )
  );
}
