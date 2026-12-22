import { createHash, randomInt, randomUUID } from "node:crypto";
import type { IdentityQueryPool } from "./postgres-runtime-query.js";
import { activationAttemptDigest } from "./activation-digest.js";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function createAdminInvites(
  database: IdentityQueryPool,
  activationKey: Buffer,
  configuredTeam: readonly string[]
) {
  const team = Array.from(new Set(configuredTeam.map((id) => id.toLowerCase())));
  if (
    team.length !== 6 ||
    configuredTeam.length !== 6 ||
    !team.every((id) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))
  )
    throw Error("A equipe administrativa exige seis contas individuais.");
  async function command(
    token: string,
    id: string | null,
    email: string | null,
    target: string | null,
    verifier: Buffer | null,
    cancel: boolean | null
  ) {
    const hash = createHash("sha256").update(token).digest("hex");
    const result = await database.query<{ ok: boolean }>(
      "SELECT app.admin_invite_action($1,$2,$3,$4,$5,$6,$7) AS ok",
      [hash, id, email, target, verifier, cancel, team]
    );
    return result.rows[0]?.ok === true;
  }
  return {
    canIssue: (token: string) => command(token, null, null, null, null, null),
    async issue(token: string, email: string, condominiumId: string) {
      const invitationId = randomUUID();
      const code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join("");
      const verified = await command(
        token,
        invitationId,
        email,
        condominiumId,
        activationAttemptDigest(activationKey, invitationId, code),
        false
      );
      return verified ? { invitationId, code } : undefined;
    },
    revoke: (token: string, id: string) => command(token, id, null, null, null, true)
  };
}
