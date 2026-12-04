import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AuthorizedCondominiumContext } from "../identity/authorized-condominium-context.js";
import { chatIdPattern, type ChatRepository } from "../chats/chat-repository.js";
import {
  LargeDocumentUploadError,
  stagedLargeDocumentAdmission,
  type LargeDocumentUploadAdmission,
  type LargeDocumentUploadController
} from "../documents/large-document-upload.js";
import { standardPdfUploadBytes } from "../../shared/large-document-upload.js";
import { TenantWorkLimitExceededError } from "../operations/tenant-work-limiter.js";
import { PassThrough, type Readable } from "node:stream";

type State = {
  admission: LargeDocumentUploadAdmission;
  background: boolean;
  handler: boolean;
  pending?: Promise<unknown>;
  done?: () => void;
  handling?: Promise<void>;
  cleanup?: Promise<void>;
};
const header = (request: FastifyRequest, name: string) =>
  typeof request.headers[name] === "string" ? (request.headers[name] as string) : undefined;

export function registerLargeDocumentIngress(
  app: FastifyInstance,
  options: Readonly<{
    controller: LargeDocumentUploadController;
    replayReady: boolean;
    current(request: FastifyRequest, refresh: boolean): Promise<AuthorizedCondominiumContext>;
    chats: ChatRepository;
    consume(context: AuthorizedCondominiumContext): void;
  }>
) {
  const states = new WeakMap<FastifyRequest, State>(),
    active = new Set<State>();
  async function finish(state: State): Promise<void> {
    if (state.cleanup) return state.cleanup;
    state.cleanup = (async () => {
      try {
        await state.pending?.catch(() => undefined);
        await state.handling;
        await state.admission.finish();
      } finally {
        active.delete(state);
      }
    })();
    return state.cleanup;
  }
  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof LargeDocumentUploadError)
      return reply.code(error.statusCode).send({ code: error.code, message: error.message });
    if (error instanceof TenantWorkLimitExceededError)
      return reply
        .header("retry-after", String(error.retryAfterSeconds))
        .code(429)
        .send({ message: "Tente novamente em instantes." });
    throw error;
  };
  app.addHook("onRequest", async (request, reply) => {
    if (
      request.method !== "POST" ||
      request.routeOptions.url !== "/v1/condominiums/:condominiumId/documents"
    )
      return;
    let state: State | undefined;
    try {
      const context = await options.current(request, true);
      if (!context.permissions.includes("document:upload"))
        throw new LargeDocumentUploadError("large_upload_not_authorized", 403);
      const mediaType =
        header(request, "content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
      const declared = header(request, "x-document-size"),
        length = header(request, "content-length");
      if (
        [declared, length].some((value) => value !== undefined && !/^[1-9][0-9]{0,9}$/u.test(value))
      )
        throw new LargeDocumentUploadError("large_upload_invalid", 400);
      if (declared && length && Number(declared) !== Number(length))
        throw new LargeDocumentUploadError("large_upload_integrity", 422);
      const expectedBytes = Number(
        declared ??
          length ??
          (mediaType === "application/pdf" ? standardPdfUploadBytes : 10 * 1024 * 1024)
      );
      const large = mediaType === "application/pdf" && expectedBytes > standardPdfUploadBytes;
      const chatId = header(request, "x-chat-id") ?? header(request, "x-conversation-chat-id");
      if (large && !declared) throw new LargeDocumentUploadError("large_upload_invalid", 400);
      if (chatId && (!chatIdPattern.test(chatId) || !(await options.chats.find(context, chatId))))
        throw new LargeDocumentUploadError("large_upload_not_authorized", 403);
      const admission = await options.controller.begin(
        context,
        {
          expectedBytes,
          mediaType,
          ...(chatId ? { chatId } : {}),
          ...(header(request, "x-conversation-request-id")
            ? { requestId: header(request, "x-conversation-request-id")! }
            : {})
        },
        () => options.current(request, false),
        () => options.current(request, true),
        options.replayReady
      );
      state = { admission, handler: false, background: false };
      states.set(request, state);
      active.add(state);
      options.consume(context);
    } catch (error) {
      if (state) await finish(state);
      return fail(reply, error);
    }
  });
  app.addHook("preHandler", async (request, reply) => {
    const state = states.get(request);
    if (!state) return;
    try {
      state.admission.signal.throwIfAborted();
      if (state.admission.large) {
        if (stagedLargeDocumentAdmission(request.body) !== state.admission)
          throw new LargeDocumentUploadError("large_upload_invalid", 400);
        state.pending = state.admission.materialize();
        request.body = await state.pending;
      }
      state.admission.signal.throwIfAborted();
    } catch (error) {
      await finish(state);
      return fail(
        reply,
        state.admission.signal.aborted
          ? new LargeDocumentUploadError("large_upload_timeout", 408)
          : error
      );
    }
  });
  app.addHook("onRequestAbort", async (request) => {
    const state = states.get(request);
    if (!state) return;
    state.admission.abort();
    if (!state.handler && !state.background) await finish(state).catch(() => undefined);
  });
  app.addHook("onResponse", async (request) => {
    const state = states.get(request);
    if (state && !state.background && !state.handler) await finish(state).catch(() => undefined);
  });
  app.addHook("onSend", async (request, reply, payload) => {
    if (states.has(request) && reply.statusCode >= 400 && !request.raw.complete)
      reply.header("connection", "close");
    return payload;
  });
  app.addHook("onClose", async () => {
    for (const state of active) state.admission.abort();
    await Promise.allSettled([...active].map(finish));
  });
  return Object.freeze({
    admission: (request: FastifyRequest) => states.get(request)?.admission,
    async parse(request: FastifyRequest, payload: Readable) {
      const state = states.get(request);
      if (!state?.admission.large) return undefined;
      const bounded = new PassThrough({ highWaterMark: 65536 });
      const forward = (error: Error) => bounded.destroy(error);
      payload.on("error", forward);
      payload.pipe(bounded);
      state.pending = state.admission.stage(bounded);
      try {
        return await state.pending;
      } catch (error) {
        payload.unpipe(bounded);
        payload.pause();
        await finish(state);
        throw error;
      } finally {
        payload.removeListener("error", forward);
      }
    },
    enterHandler(request: FastifyRequest) {
      const state = states.get(request);
      if (!state) return;
      state.handler = true;
      state.handling = new Promise<void>((resolve) => {
        state.done = resolve;
      });
    },
    transferToBackground(request: FastifyRequest) {
      const state = states.get(request);
      if (state) {
        state.handler = false;
        state.background = true;
      }
    },
    async leaveHandler(request: FastifyRequest) {
      const state = states.get(request);
      if (!state || state.background) return;
      state.handler = false;
      state.done?.();
      await finish(state);
    },
    async finishBackground(request: FastifyRequest) {
      const state = states.get(request);
      if (!state) return;
      state.background = false;
      state.done?.();
      await finish(state);
    }
  });
}
