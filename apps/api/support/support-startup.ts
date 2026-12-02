import type { Pool } from "pg";
import { normalizeFeedbackReviewers } from "../answers/message-feedback.js";
export function supportRecipientFromEnvironment(
  environment: NodeJS.ProcessEnv,
  reviewerId: string | undefined = environment.SUPPORT_REVIEWER_USER_ID
): string | undefined {
  const ids = supportRecipientsFromEnvironment(environment, reviewerId);
  if (ids && ids.length !== 1) throw new Error("Use a configuração de equipe do suporte humano.");
  return ids?.[0];
}
export function supportRecipientsFromEnvironment(
  environment: NodeJS.ProcessEnv,
  reviewerId: string | undefined = environment.SUPPORT_REVIEWER_USER_ID
): readonly string[] | undefined {
  const flag = environment.ALVITRA_SUPPORT_ENABLED?.trim().toLowerCase();
  if (flag === undefined || flag === "false") return undefined;
  const ids = normalizeFeedbackReviewers(
    environment.SUPPORT_REVIEWER_USER_IDS === undefined
      ? reviewerId === undefined
        ? []
        : [reviewerId]
      : environment.SUPPORT_REVIEWER_USER_IDS.split(",")
  );
  if (flag !== "true" || !ids.length)
    throw new Error("O suporte humano exige configuração e destinatários válidos.");
  return ids;
}
export async function assertSupportChatReady(
  pool: Pick<Pool, "connect">,
  recipients: string | readonly string[]
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL ROLE app_runtime");
    const ids = normalizeFeedbackReviewers(
      typeof recipients === "string" ? [recipients] : recipients
    );
    if (!ids.length) throw new Error();
    for (const recipientId of ids) {
      await client.query("SELECT set_config('app.user_id',$1,true)", [recipientId]);
      const result = await client.query<{ ready: boolean }>(`SELECT (
      (SELECT count(*)=3 AND bool_and(c.relrowsecurity AND c.relforcerowsecurity)
         AND bool_and(has_table_privilege('app_runtime',c.oid,'SELECT') AND has_table_privilege('app_runtime',c.oid,'INSERT')
           AND NOT has_table_privilege('app_runtime',c.oid,'UPDATE') AND NOT has_table_privilege('app_runtime',c.oid,'DELETE')
           AND NOT has_table_privilege('app_worker',c.oid,'SELECT') AND NOT has_table_privilege('app_worker',c.oid,'INSERT'))
       FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='app' AND c.relname IN ('support_threads','support_messages','support_thread_recipients'))
      AND EXISTS (SELECT 1 FROM app.users WHERE id=app.current_user_id() AND status='active')
    ) AS ready`);
      if (result.rows[0]?.ready !== true) throw new Error();
    }
    await client.query("COMMIT");
  } catch {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* Preserve a generic startup failure. */
    }
    throw new Error("O banco não comprovou as condições do suporte humano.");
  } finally {
    client.release();
  }
}
