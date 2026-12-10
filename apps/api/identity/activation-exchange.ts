import type { Pool } from "pg";
import type { AccountAuthService } from "./account-auth.js";
import type { AccountSecurityService } from "./account-security.js";
import { activationAttemptDigest } from "./activation-digest.js";

/** Entrada futura para quem já possui MFA. A composição publicada não registra esta operação. */
export async function completeActivationExchange(
  dependencies: {
    security: Pick<AccountSecurityService, "completeMfaChallenge">;
    auth: Pick<AccountAuthService, "logout">;
    database: Pick<Pool, "query">;
    activationKey: Buffer;
  },
  input: { invitationId: string; attempt: unknown; challengeId: string; factor: string }
) {
  const verifier = activationAttemptDigest(
    dependencies.activationKey,
    input.invitationId,
    input.attempt
  );
  const session = await dependencies.security.completeMfaChallenge(input.challengeId, input.factor);
  let accepted = false;
  try {
    const result = await dependencies.database.query<{ consumed: boolean }>(
      "SELECT app.consume_future_activation($1, $2, $3) AS consumed",
      [input.invitationId, session.account.userId, verifier]
    );
    accepted = result.rows[0]?.consumed === true;
    return accepted ? session : undefined;
  } finally {
    if (!accepted) await dependencies.auth.logout(session.token);
  }
}
