import type { Pool, PoolClient } from "pg";
import type { LargeOriginalPolicyRepository } from "./large-document-upload.js";
import type { AuthorizedCondominiumContext } from "../identity/authorized-condominium-context.js";

/** Somente SELECT sob runtime/RLS. Não aprova arquivo, habilita política ou aplica a 051. */
export function createPostgresLargeOriginalPolicyRepository(
  pool: Pick<Pool, "connect">
): LargeOriginalPolicyRepository {
  return Object.freeze({
    async read(context: AuthorizedCondominiumContext) {
      const client: PoolClient = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL ROLE app_runtime");
        let userId: string = context.userId;
        if (!/^[a-f0-9-]{36}$/iu.test(userId)) {
          const resolved = await client.query<{ user_id: string | null }>(
            "SELECT app.resolve_user_id($1) AS user_id",
            [userId]
          );
          userId = resolved.rows[0]?.user_id ?? "";
        }
        if (!/^[a-f0-9-]{36}$/iu.test(userId)) throw new Error("Identidade indisponível.");
        await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
        await client.query("SELECT set_config('app.condominium_id', $1, true)", [
          context.condominiumId
        ]);
        const result = await client.query<{
          enabled: boolean;
          maximum_bytes: string | number;
          admission_mode: "exact_original" | "authorized_member";
          content_sha256: string | null;
          size_bytes: string | number | null;
          valid_until: Date | string | null;
        }>(`
          SELECT policy.enabled, policy.maximum_bytes, policy.admission_mode, approved_original.content_sha256,
            approved_original.size_bytes, approved_original.valid_until
          FROM app.large_original_policy AS policy
          LEFT JOIN app.large_original_authorizations AS approved_original
            ON approved_original.condominium_id = app.current_condominium_id()
            AND approved_original.uploaded_by_user_id = app.current_user_id()
            AND approved_original.valid_from <= clock_timestamp()
            AND approved_original.valid_until > clock_timestamp()
            AND approved_original.size_bytes <= policy.maximum_bytes
          WHERE policy.singleton
          ORDER BY approved_original.content_sha256
          LIMIT 33
        `);
        await client.query("COMMIT");
        const first = result.rows[0];
        return Object.freeze({
          enabled: first?.enabled === true,
          admissionMode: first?.admission_mode ?? "exact_original",
          maximumBytes: Number(first?.maximum_bytes ?? 167772160),
          originals: Object.freeze(
            result.rows
              .filter((row) => row.content_sha256 !== null)
              .map((row) =>
                Object.freeze({
                  contentSha256: row.content_sha256!,
                  sizeBytes: Number(row.size_bytes),
                  validUntil: new Date(row.valid_until!).toISOString()
                })
              )
          )
        });
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          /* A causa original fica privada. */
        }
        throw error;
      } finally {
        client.release();
      }
    }
  });
}
