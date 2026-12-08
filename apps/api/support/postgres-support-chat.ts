import type { Pool, PoolClient } from "pg";
import type { SupportMessage, SupportThread } from "../../shared/support-chat.js";
import { SupportChatError, type SupportChatStore } from "./support-chat.js";

type ThreadRow = {
  id: string;
  participant_id: string;
  condominium_id: string;
  recipient_id: string | null;
  created_at: Date | string;
};
type MessageRow = {
  id: string;
  thread_id: string;
  sender: "participant" | "support";
  body: string;
  created_at: Date | string;
  input_hash: string;
};
const threadValue = (row: ThreadRow): SupportThread => ({
  id: row.id,
  participantId: row.participant_id,
  condominiumId: row.condominium_id,
  recipientId: row.recipient_id,
  createdAt: new Date(row.created_at).toISOString()
});
const messageValue = (row: MessageRow): SupportMessage => ({
  id: row.id,
  threadId: row.thread_id,
  sender: row.sender,
  text: row.body,
  createdAt: new Date(row.created_at).toISOString()
});
export function createPostgresSupportChatStore(pool: Pick<Pool, "connect">): SupportChatStore {
  async function transaction<T>(
    userId: string,
    condominiumId: string | undefined,
    run: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL ROLE app_runtime");
      await client.query(
        "SELECT set_config('app.user_id',$1,true),set_config('app.condominium_id',$2,true)",
        [userId, condominiumId ?? ""]
      );
      const result = await run(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* No content or connection details in errors. */
      }
      if (error instanceof SupportChatError) throw error;
      throw new SupportChatError(503, "Não foi possível salvar ou recuperar o atendimento.");
    } finally {
      client.release();
    }
  }
  return {
    durable: true,
    findParticipant: (userId, condominiumId) =>
      transaction(userId, condominiumId, async (client) => {
        const row = (
          await client.query<ThreadRow>(
            "SELECT * FROM app.support_threads WHERE participant_id=app.current_user_id() AND condominium_id=$1",
            [condominiumId]
          )
        ).rows[0];
        return row ? threadValue(row) : undefined;
      }),
    find: (userId, id, condominiumId) =>
      transaction(userId, condominiumId, async (client) => {
        const row = (
          await client.query<ThreadRow>("SELECT * FROM app.support_threads WHERE id=$1", [id])
        ).rows[0];
        return row ? threadValue(row) : undefined;
      }),
    inbox: (userId, before, participantIds) =>
      transaction(userId, undefined, async (client) => {
        const [time, id] = before?.split("|") ?? [];
        return (
          await client.query<ThreadRow>(
            "SELECT * FROM app.support_threads WHERE EXISTS (SELECT 1 FROM app.support_thread_recipients r WHERE r.thread_id=support_threads.id AND r.recipient_user_id=app.current_user_id()) AND ($1::timestamptz IS NULL OR (created_at,id)<($1::timestamptz,$2::uuid))" +
              (participantIds === undefined ? "" : " AND participant_id=ANY($3::uuid[])") +
              " ORDER BY created_at DESC,id DESC LIMIT 51",
            participantIds === undefined
              ? [time ?? null, id ?? null]
              : [time ?? null, id ?? null, [...participantIds]]
          )
        ).rows.map(threadValue);
      }),
    messages: (userId, threadId, after, condominiumId) =>
      transaction(userId, condominiumId, async (client) => {
        const [time, id] = after?.split("|") ?? [];
        return (
          await client.query<MessageRow>(
            "SELECT * FROM app.support_messages WHERE thread_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)>($2::timestamptz,$3::uuid)) ORDER BY created_at,id LIMIT 51",
            [threadId, time ?? null, id ?? null]
          )
        ).rows.map(messageValue);
      }),
    append: (userId, thread, message) =>
      transaction(userId, thread.condominiumId, async (client) => {
        if (userId === thread.participantId) {
          const inserted = await client.query(
            "INSERT INTO app.support_threads(id,participant_id,condominium_id,recipient_id,created_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING",
            [
              thread.id,
              thread.participantId,
              thread.condominiumId,
              thread.recipientId,
              thread.createdAt
            ]
          );
          if (inserted.rowCount === 1)
            await client.query(
              "INSERT INTO app.support_thread_recipients(thread_id,recipient_user_id) SELECT $1,unnest($2::uuid[])",
              [thread.id, thread.recipientIds ?? (thread.recipientId ? [thread.recipientId] : [])]
            );
        }
        const current = (
          await client.query<ThreadRow>(
            "SELECT * FROM app.support_threads WHERE id=$1 AND participant_id=$2 AND condominium_id=$3 AND recipient_id IS NOT DISTINCT FROM $4::uuid",
            [thread.id, thread.participantId, thread.condominiumId, thread.recipientId]
          )
        ).rows[0];
        if (!current) throw new SupportChatError(404);
        const inserted = await client.query(
          "INSERT INTO app.support_messages(id,thread_id,sender_id,sender,request_id,input_hash,body,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(sender_id,request_id) DO NOTHING",
          [
            message.id,
            thread.id,
            userId,
            message.sender,
            message.requestId,
            message.inputHash,
            message.text,
            message.createdAt
          ]
        );
        const saved = (
          await client.query<MessageRow>(
            "SELECT * FROM app.support_messages WHERE sender_id=app.current_user_id() AND request_id=$1",
            [message.requestId]
          )
        ).rows[0];
        if (!saved) {
          if (inserted.rowCount === 0)
            throw new SupportChatError(409, "Esta tentativa já foi usada para outra mensagem.");
          throw new SupportChatError(503);
        }
        if (saved.input_hash !== message.inputHash)
          throw new SupportChatError(409, "Esta tentativa já foi usada para outra mensagem.");
        return messageValue(saved);
      })
  };
}
