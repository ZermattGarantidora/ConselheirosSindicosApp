import type { Pool, PoolClient } from "pg";
import { ConversationStoreError, scopeKey, type ConversationScope } from "./conversation-store.js";
import type { MessageFeedbackStore, StoredMessageFeedback } from "./message-feedback.js";

type Row = {
  id: string;
  entry_id: string;
  message_id: string;
  user_id: string;
  recipient_user_id: string | null;
  request_id: string;
  input_hash: string;
  classification: StoredMessageFeedback["classification"];
  comment: string | null;
  created_at: Date | string;
};
const map = (row: Row): StoredMessageFeedback => ({
  feedbackId: row.id,
  entryId: row.entry_id,
  messageId: row.message_id,
  userId: row.user_id,
  recipientId: row.recipient_user_id,
  requestId: row.request_id,
  inputHash: row.input_hash,
  classification: row.classification,
  comment: row.comment,
  createdAt: new Date(row.created_at).toISOString()
});

export function createPostgresMessageFeedbackStore(
  pool: Pick<Pool, "connect">
): MessageFeedbackStore {
  async function transaction<T>(
    userId: string,
    scope: ConversationScope | undefined,
    run: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL ROLE app_runtime");
      const user = /^[0-9a-f-]{36}$/iu.test(userId)
        ? userId
        : (
            await client.query<{ user_id: string }>("SELECT app.resolve_user_id($1) AS user_id", [
              userId
            ])
          ).rows[0]?.user_id;
      if (!user) throw new ConversationStoreError(404);
      await client.query(
        "SELECT set_config('app.user_id', $1, true), set_config('app.condominium_id', $2, true)",
        [user, scope?.kind === "chat" ? scope.condominiumId : ""]
      );
      const value = await run(client);
      await client.query("COMMIT");
      return value;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* Preservar falha sem conteúdo. */
      }
      if (error instanceof ConversationStoreError) throw error;
      throw new ConversationStoreError(503, "Não foi possível salvar ou recuperar a avaliação.");
    } finally {
      client.release();
    }
  }
  return {
    durable: true,
    save: (scope, value) =>
      transaction(scope.userId, scope, async (client) => {
        // RLS e vínculo canônico são revalidados na mesma transação da gravação.
        const entry = await client.query(
          `SELECT id FROM app.conversation_entries WHERE id=$1 AND owner_user_id=app.current_user_id() AND scope_key=$2
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(messages) m WHERE m->>'id'=$3 AND m->>'role'='assistant') FOR SHARE`,
          [value.entryId, scopeKey(scope), value.messageId]
        );
        if (entry.rowCount !== 1) throw new ConversationStoreError(404);
        const inserted = await client.query(
          `INSERT INTO app.message_feedback (id,entry_id,message_id,user_id,recipient_user_id,request_id,input_hash,classification,comment,created_at)
         VALUES ($1,$2,$3,app.current_user_id(),$4,$5,$6,$7,$8,$9) ON CONFLICT (user_id,request_id) DO NOTHING RETURNING id`,
          [
            value.feedbackId,
            value.entryId,
            value.messageId,
            value.recipientId,
            value.requestId,
            value.inputHash,
            value.classification,
            value.comment,
            value.createdAt
          ]
        );
        if (inserted.rowCount === 1 && value.recipientIds !== undefined) {
          for (const recipientId of value.recipientIds)
            await client.query(
              "INSERT INTO app.message_feedback_recipients (feedback_id,recipient_user_id) VALUES ($1,$2)",
              [value.feedbackId, recipientId]
            );
        }
        if (inserted.rowCount === 1 && value.summaryRecipients?.length) {
          await client.query(
            "INSERT INTO app.feedback_positive_recipients(feedback_id, recipient_user_id) SELECT $1, unnest($2::uuid[])",
            [value.feedbackId, value.summaryRecipients]
          );
        }
        const saved = (
          await client.query<Row>(
            "SELECT * FROM app.message_feedback WHERE user_id=app.current_user_id() AND request_id=$1",
            [value.requestId]
          )
        ).rows[0];
        if (!saved) throw new ConversationStoreError(503);
        if (saved.input_hash !== value.inputHash)
          throw new ConversationStoreError(
            409,
            "Esta tentativa já foi usada para outra avaliação."
          );
        return map(saved);
      }),
    latest: (scope, entryId, messageId) =>
      transaction(scope.userId, scope, async (client) => {
        const row = (
          await client.query<Row>(
            `SELECT f.* FROM app.message_feedback f JOIN app.conversation_entries e ON e.id=f.entry_id
         WHERE f.user_id=app.current_user_id() AND e.owner_user_id=app.current_user_id() AND e.scope_key=$1
         AND f.entry_id=$2 AND f.message_id=$3 ORDER BY f.sequence DESC LIMIT 1`,
            [scopeKey(scope), entryId, messageId]
          )
        ).rows[0];
        return row ? map(row) : undefined;
      }),
    summary: (userId) =>
      transaction(userId, undefined, async (client) => {
        const result = await client.query<{
          correct: number;
          incomplete: number;
          incorrect: number;
        }>("SELECT * FROM app.feedback_rating_summary()");
        if (!result.rows[0]) throw new ConversationStoreError(503);
        return result.rows[0];
      }),
    inbox: (userId, before) =>
      transaction(userId, undefined, async (client) => {
        const [time, id] = before?.split("|") ?? [];
        const result = await client.query<Row>(
          `SELECT id,entry_id,message_id,user_id,recipient_user_id,request_id,input_hash,classification,comment,created_at
         FROM app.message_feedback WHERE (recipient_user_id=app.current_user_id()
           OR EXISTS (SELECT 1 FROM app.message_feedback_recipients r
             WHERE r.feedback_id=app.message_feedback.id AND r.recipient_user_id=app.current_user_id()))
         AND classification IN ('incomplete','incorrect')
         AND ($1::timestamptz IS NULL OR (created_at,id)<($1::timestamptz,$2::uuid)) ORDER BY created_at DESC,id DESC LIMIT 51`,
          [time ?? null, id ?? null]
        );
        return result.rows.map(map);
      })
  };
}
