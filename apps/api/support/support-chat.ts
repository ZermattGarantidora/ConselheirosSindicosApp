import { createHash, randomUUID } from "node:crypto";
import {
  supportMessageLimit,
  type SupportMessage,
  type SupportPage,
  type SupportThread
} from "../../shared/support-chat.js";
import {
  AccessDeniedError,
  type AuthorizedCondominiumContext
} from "../identity/authorized-condominium-context.js";

export class SupportChatError extends Error {
  constructor(
    public readonly statusCode: number,
    message = "Atendimento indisponível ou acesso não autorizado."
  ) {
    super(message);
  }
}
export type StoredSupportMessage = SupportMessage &
  Readonly<{ senderId: string; requestId: string; inputHash: string }>;
export interface SupportChatStore {
  readonly durable: boolean;
  find(userId: string, id: string, condominiumId?: string): Promise<SupportThread | undefined>;
  inbox(userId: string, before?: string): Promise<readonly SupportThread[]>;
  messages(
    userId: string,
    id: string,
    after?: string,
    condominiumId?: string
  ): Promise<readonly SupportMessage[]>;
  append(
    userId: string,
    thread: SupportThread,
    message: StoredSupportMessage
  ): Promise<SupportMessage>;
}
export type SupportChatPolicy = Readonly<{
  dataPolicyRevision: "synthetic-only";
  allowedUserIds: readonly string[];
  expiresAt: string;
}>;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const supportCursor = (item: { createdAt: string; id: string }) =>
  `${item.createdAt}|${item.id}`;
export function validateSupportCursor(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new SupportChatError(400);
  const [time, id, extra] = value.split("|");
  if (
    !time ||
    !id ||
    extra !== undefined ||
    !uuid.test(id) ||
    !Number.isFinite(Date.parse(time)) ||
    new Date(time).toISOString() !== time
  )
    throw new SupportChatError(400);
  return value;
}
function page<T extends { createdAt: string; id: string }>(items: readonly T[]): SupportPage<T> {
  const visible = items.slice(0, 50);
  return { items: visible, nextCursor: items.length > 50 ? supportCursor(visible[49]!) : null };
}
function threadId(userId: string, condominiumId: string, recipientId: string) {
  const h = hash(["support-v1", userId, condominiumId, recipientId]).slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export function createSupportChatService(options: {
  store: SupportChatStore;
  recipientId?: string;
  policy?: SupportChatPolicy;
  now(): Date;
  authorize(thread: SupportThread): Promise<void>;
}) {
  const recipientId = options.recipientId;
  const policy = options.policy === undefined ? undefined : structuredClone(options.policy);
  if (recipientId !== undefined && !uuid.test(recipientId))
    throw new Error("Destinatário de suporte inválido.");
  const enabled = recipientId !== undefined;
  if (
    enabled &&
    (!policy ||
      policy.dataPolicyRevision !== "synthetic-only" ||
      !Number.isFinite(Date.parse(policy.expiresAt)) ||
      !policy.allowedUserIds.length ||
      policy.allowedUserIds.some((id) => typeof id !== "string" || !id.trim()))
  )
    throw new Error("O suporte exige autorização sintética delimitada.");
  const reviewer = (userId: string) => enabled && userId === recipientId;
  function configured(): string {
    if (!recipientId)
      throw new SupportChatError(503, "O suporte humano ainda não está configurado.");
    if (!policy || options.now().getTime() >= Date.parse(policy.expiresAt))
      throw new SupportChatError(503, "A autorização do suporte humano está expirada.");
    return recipientId;
  }
  function participant(context: AuthorizedCondominiumContext): SupportThread {
    const recipient = configured();
    if (!policy!.allowedUserIds.includes(context.userId)) throw new SupportChatError(403);
    return {
      id: threadId(context.userId, context.condominiumId, recipient),
      participantId: context.userId,
      condominiumId: context.condominiumId,
      recipientId: recipient,
      createdAt: options.now().toISOString()
    };
  }
  async function access(userId: string, id: unknown) {
    configured();
    if (typeof id !== "string" || !uuid.test(id)) throw new SupportChatError(400);
    const thread = await options.store.find(userId, id);
    if (
      !thread ||
      thread.recipientId !== recipientId ||
      !policy!.allowedUserIds.includes(thread.participantId) ||
      (thread.participantId !== userId && !reviewer(userId))
    )
      throw new SupportChatError(404);
    await options.authorize(thread);
    return thread;
  }
  async function write(userId: string, thread: SupportThread, input: unknown) {
    const value = input as { requestId?: unknown; text?: unknown } | null;
    if (
      !value ||
      typeof value.requestId !== "string" ||
      !uuid.test(value.requestId) ||
      typeof value.text !== "string" ||
      !value.text.trim() ||
      value.text.trim().length > supportMessageLimit ||
      Array.from(value.text).some(
        (character) =>
          character.charCodeAt(0) < 32 && ![9, 10, 13].includes(character.charCodeAt(0))
      )
    )
      throw new SupportChatError(400, "Escreva uma mensagem de até 2.000 caracteres.");
    await options.authorize(thread);
    const text = value.text.trim();
    configured();
    const message: StoredSupportMessage = {
      id: randomUUID(),
      threadId: thread.id,
      senderId: userId,
      sender: userId === thread.participantId ? "participant" : "support",
      requestId: value.requestId,
      inputHash: hash([thread.id, userId, text]),
      text,
      createdAt: options.now().toISOString()
    };
    return options.store.append(userId, thread, message);
  }
  return {
    durable: options.store.durable,
    capability: (userId: string) => ({
      enabled,
      canReview: reviewer(userId),
      durable: options.store.durable
    }),
    async history(context: AuthorizedCondominiumContext, after?: unknown) {
      const cursor = validateSupportCursor(after),
        candidate = participant(context);
      await options.authorize(candidate);
      const thread = await options.store.find(context.userId, candidate.id, context.condominiumId);
      return {
        threadId: candidate.id,
        ...page(
          thread
            ? await options.store.messages(
                context.userId,
                candidate.id,
                cursor,
                context.condominiumId
              )
            : []
        )
      };
    },
    async send(context: AuthorizedCondominiumContext, input: unknown) {
      return write(context.userId, participant(context), input);
    },
    async inbox(userId: string, before?: unknown) {
      configured();
      if (!reviewer(userId)) throw new SupportChatError(403);
      const items = await options.store.inbox(userId, validateSupportCursor(before));
      for (const item of items) {
        if (!policy!.allowedUserIds.includes(item.participantId)) throw new SupportChatError(503);
        if (item.recipientId !== recipientId) throw new SupportChatError(503);
        try {
          await options.authorize(item);
        } catch (error) {
          if (error instanceof AccessDeniedError)
            throw new SupportChatError(503, "Atualize os atendimentos após a alteração de acesso.");
          throw error;
        }
      }
      return page(items);
    },
    async review(userId: string, id: unknown, after?: unknown) {
      if (!reviewer(userId)) throw new SupportChatError(403);
      const thread = await access(userId, id);
      return {
        threadId: thread.id,
        ...page(await options.store.messages(userId, thread.id, validateSupportCursor(after)))
      };
    },
    async reply(userId: string, id: unknown, input: unknown) {
      if (!reviewer(userId)) throw new SupportChatError(403);
      return write(userId, await access(userId, id), input);
    }
  };
}
export function createInMemorySupportChatStore(): SupportChatStore {
  const threads = new Map<string, SupportThread>(),
    messages: StoredSupportMessage[] = [];
  const allowed = (userId: string, thread: SupportThread | undefined) =>
    thread && (thread.participantId === userId || thread.recipientId === userId);
  const compare = (a: { createdAt: string; id: string }, b: { createdAt: string; id: string }) =>
    supportCursor(a).localeCompare(supportCursor(b));
  const publicMessage = ({
    id,
    threadId,
    sender,
    text,
    createdAt
  }: SupportMessage): SupportMessage => ({ id, threadId, sender, text, createdAt });
  return {
    durable: false,
    async find(userId, id) {
      const thread = threads.get(id);
      return allowed(userId, thread) ? thread : undefined;
    },
    async inbox(userId, before) {
      return [...threads.values()]
        .filter((t) => t.recipientId === userId && (!before || supportCursor(t) < before))
        .sort((a, b) => compare(b, a))
        .slice(0, 51);
    },
    async messages(userId, id, after) {
      if (!allowed(userId, threads.get(id))) throw new SupportChatError(404);
      return messages
        .filter((m) => m.threadId === id && (!after || supportCursor(m) > after))
        .sort(compare)
        .slice(0, 51)
        .map(publicMessage);
    },
    async append(userId, thread, message) {
      if (!allowed(userId, thread) || (userId !== thread.participantId && !threads.has(thread.id)))
        throw new SupportChatError(404);
      const previous = messages.find(
        (m) => m.senderId === userId && m.requestId === message.requestId
      );
      if (previous) {
        if (previous.inputHash !== message.inputHash)
          throw new SupportChatError(409, "Esta tentativa já foi usada para outra mensagem.");
        return publicMessage(previous);
      }
      if (!threads.has(thread.id)) threads.set(thread.id, structuredClone(thread));
      messages.push(structuredClone(message));
      return publicMessage(message);
    }
  };
}
