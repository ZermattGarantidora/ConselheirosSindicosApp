import { createHmac } from "node:crypto";

/** Verificação futura. A chave é exclusiva para ativação e nunca segue para o banco. */
export function activationAttemptDigest(
  key: Buffer,
  invitationId: string,
  attempt: unknown
): Buffer | null {
  if (key.length !== 32) throw new Error("Chave de ativação inválida.");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(invitationId))
    throw new Error("Identificador de convite inválido.");
  if (typeof attempt !== "string" || !/^[A-Za-z2-9]{6}$/u.test(attempt)) return null;
  return createHmac("sha256", key)
    .update(
      JSON.stringify(["alvitra-activation-v1", invitationId.toLowerCase(), attempt.toUpperCase()])
    )
    .digest();
}
