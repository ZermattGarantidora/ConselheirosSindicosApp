import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Pool, PoolClient } from "pg";
import { createPostgresMessageFeedbackStore } from "../../apps/api/answers/postgres-message-feedback-store.js";
import { createPostgresConversationStore } from "../../apps/api/answers/postgres-conversation-store.js";
import { createUserId } from "../../apps/api/identity/authorized-condominium-context.js";
import type { StoredMessageFeedback } from "../../apps/api/answers/message-feedback.js";

const userId = "11111111-1111-4111-8111-111111111111",
  entryId = "22222222-2222-4222-8222-222222222222";
const scope = {
  kind: "chat" as const,
  userId: createUserId(userId),
  condominiumId: "33333333-3333-4333-8333-333333333333",
  chatId: "44444444-4444-4444-8444-444444444444"
};
const value: StoredMessageFeedback = {
  feedbackId: "55555555-5555-4555-8555-555555555555",
  userId,
  entryId,
  messageId: `${entryId}:assistant`,
  requestId: "66666666-6666-4666-8666-666666666666",
  inputHash: "a".repeat(64),
  recipientId: "77777777-7777-4777-8777-777777777777",
  classification: "incorrect",
  comment: "FICTÍCIO. Conferir a exceção.",
  createdAt: "2026-12-01T12:00:00.000Z"
};
function fake(
  options: {
    denied?: boolean;
    fail?: boolean;
    rollbackFail?: boolean;
    conflict?: boolean;
    empty?: boolean;
    unresolved?: boolean;
    inserted?: boolean;
    recipientFail?: boolean;
  } = {}
) {
  const queries: { sql: string; values?: readonly unknown[] | undefined }[] = [];
  const row = {
    id: value.feedbackId,
    user_id: userId,
    recipient_user_id: value.recipientId,
    entry_id: entryId,
    message_id: value.messageId,
    request_id: value.requestId,
    input_hash: options.conflict ? "b".repeat(64) : value.inputHash,
    classification: value.classification,
    comment: value.comment,
    created_at: value.createdAt
  };
  const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
    queries.push({ sql, values });
    if (sql === "ROLLBACK" && options.rollbackFail) throw new Error("FICTÍCIO. Falha de rollback.");
    if (sql.includes("resolve_user_id"))
      return { rows: [{ user_id: options.unresolved ? null : userId }], rowCount: 1 };
    if (sql.startsWith("SELECT id FROM app.conversation_entries"))
      return { rows: options.denied ? [] : [{ id: entryId }], rowCount: options.denied ? 0 : 1 };
    if (sql.startsWith("INSERT INTO app.message_feedback") && options.fail)
      throw new Error("CONTEÚDO SINTÉTICO QUE NÃO DEVE VAZAR");
    if (sql.startsWith("INSERT INTO app.message_feedback_recipients") && options.recipientFail)
      throw new Error("FICTÍCIO. Falha de vínculo.");
    if (sql.startsWith("INSERT INTO app.message_feedback (") && options.inserted)
      return { rows: [{ id: value.feedbackId }], rowCount: 1 };
    if (/SELECT (\*|f\.\*|id,entry_id)/u.test(sql))
      return { rows: options.empty ? [] : [row], rowCount: options.empty ? 0 : 1 };
    return { rows: [], rowCount: 0 };
  });
  const release = vi.fn(),
    client = { query, release } as unknown as PoolClient;
  const pool = { connect: async () => client } as Pick<Pool, "connect">;
  return { pool, queries, release, row };
}
describe("persistência e fronteiras SQL do feedback", () => {
  it("AC-8212: grava seis vínculos antes do COMMIT e não os altera no replay", async () => {
    const recipients = Array.from({ length: 6 }, (_, index) =>
      `${String(index + 1).repeat(8)}-1111-4111-8111-111111111111`
    );
    const first = fake({ inserted: true });
    await createPostgresMessageFeedbackStore(first.pool).save(scope, {
      ...value,
      recipientIds: recipients
    });
    const grants = first.queries.filter((q) =>
      q.sql.startsWith("INSERT INTO app.message_feedback_recipients")
    );
    expect(grants.map((q) => q.values)).toEqual(
      recipients.map((recipient) => [value.feedbackId, recipient])
    );
    expect(first.queries.at(-1)!.sql).toBe("COMMIT");
    const replay = fake();
    await createPostgresMessageFeedbackStore(replay.pool).save(scope, {
      ...value,
      recipientIds: recipients
    });
    expect(
      replay.queries.some((q) => q.sql.startsWith("INSERT INTO app.message_feedback_recipients"))
    ).toBe(false);
    const failed = fake({ inserted: true, recipientFail: true });
    await expect(
      createPostgresMessageFeedbackStore(failed.pool).save(scope, {
        ...value,
        recipientIds: recipients
      })
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(failed.queries.at(-1)!.sql).toBe("ROLLBACK");
    expect(failed.queries.some((q) => q.sql === "COMMIT")).toBe(false);
  });
  it("AC-8210: vínculos têm RLS própria e não concedem leitura de acervo", () => {
    const sql = readFileSync(
      "infrastructure/database/049_message_feedback_recipients.sql",
      "utf8"
    );
    expect(sql).toContain("FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("PRIMARY KEY (feedback_id,recipient_user_id)");
    expect(sql).toContain("recipient_user_id=app.current_user_id()");
    expect(sql).toContain("f.user_id=app.current_user_id()");
    expect(sql).not.toMatch(/SECURITY DEFINER|BYPASSRLS|GRANT (?:UPDATE|DELETE|ALL)/u);
    expect(sql).not.toMatch(/GRANT.*(?:documents|conversation_entries)/u);
  });
  it("fixa papel/identidade/tenant e confirma somente depois de COMMIT", async () => {
    const f = fake(),
      store = createPostgresMessageFeedbackStore(f.pool);
    expect(await store.save(scope, value)).toEqual(value);
    expect(f.queries.map((q) => q.sql).slice(0, 2)).toEqual([
      "BEGIN",
      "SET LOCAL ROLE app_runtime"
    ]);
    expect(f.queries[2]!.values).toEqual([userId, scope.condominiumId]);
    expect(f.queries[3]!.values).toEqual([
      entryId,
      `chat:${scope.condominiumId}:${scope.chatId}`,
      value.messageId
    ]);
    expect(f.queries[3]!.sql).toContain("FOR SHARE");
    expect(f.queries.at(-1)!.sql).toBe("COMMIT");
    expect(f.release).toHaveBeenCalledOnce();
  });
  it.each([
    { denied: true },
    { fail: true },
    { fail: true, rollbackFail: true },
    { empty: true },
    { conflict: true }
  ])("falha faz rollback sem conteúdo: %j", async (options) => {
    const f = fake(options),
      store = createPostgresMessageFeedbackStore(f.pool);
    await expect(store.save(scope, value)).rejects.not.toThrow("CONTEÚDO SINTÉTICO");
    expect(f.queries.at(-1)!.sql).toBe("ROLLBACK");
    expect(f.queries.some((q) => q.sql === "COMMIT")).toBe(false);
    expect(f.release).toHaveBeenCalledOnce();
  });
  it("resolução de identidade, negação sem cadastro e leitura própria por escopo", async () => {
    const f = fake(),
      store = createPostgresMessageFeedbackStore(f.pool);
    expect(
      await store.latest(
        { ...scope, userId: createUserId("synthetic-subject") },
        entryId,
        value.messageId
      )
    ).toEqual(value);
    expect(f.queries.some((q) => q.sql.includes("resolve_user_id"))).toBe(true);
    expect(f.queries.find((q) => q.sql.includes("JOIN app.conversation_entries"))!.values).toEqual([
      `chat:${scope.condominiumId}:${scope.chatId}`,
      entryId,
      value.messageId
    ]);
    await expect(
      createPostgresMessageFeedbackStore(fake({ unresolved: true }).pool).latest(
        { ...scope, userId: createUserId("missing-subject") },
        entryId,
        value.messageId
      )
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(
      await createPostgresMessageFeedbackStore(fake({ empty: true }).pool).latest(
        scope,
        entryId,
        value.messageId
      )
    ).toBeUndefined();
  });
  it("recepção usa somente nova tabela, destinatário atual, cursor e projeção minimizada", async () => {
    const f = fake(),
      store = createPostgresMessageFeedbackStore(f.pool);
    expect(await store.inbox(value.recipientId!, `${value.createdAt}|${value.feedbackId}`)).toEqual(
      [value]
    );
    expect(f.queries[2]!.values).toEqual([value.recipientId, ""]);
    const read = f.queries.find((q) => q.sql.includes("LIMIT 51"))!;
    expect(read.sql).toContain("recipient_user_id=app.current_user_id()");
    expect(read.sql).not.toMatch(/conversation_entries|documents|questions|answers|citations/u);
    expect(read.values).toEqual([value.createdAt, value.feedbackId]);
  });
  it("getEntry do journal revalida escopo e não busca somente pelo ID", async () => {
    const f = fake();
    await expect(
      createPostgresConversationStore(f.pool).getEntry(scope, entryId)
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(f.queries.some((q) => q.sql.includes("hidden_at IS NULL"))).toBe(true);
    expect(f.release).toHaveBeenCalledOnce();
  });
  it("migration herda isolamento da entrada e dá apenas SELECT/INSERT na tabela de relatos", () => {
    const sql = readFileSync("infrastructure/database/047_message_feedback.sql", "utf8");
    expect(sql).toContain("FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("REFERENCES app.conversation_entries(id) ON DELETE CASCADE");
    expect(sql).toContain("UNIQUE (user_id,request_id)");
    expect(sql).toContain("m->>'id'=message_id AND m->>'role'='assistant'");
    expect(sql).toContain("length(btrim(comment)) BETWEEN 1 AND 500");
    expect(sql).not.toMatch(
      /SECURITY DEFINER|BYPASSRLS|GRANT.*(?:documents|answers|conversation_entries)/u
    );
    expect(sql).not.toMatch(/GRANT (?:UPDATE|DELETE|ALL)/u);
  });
});
