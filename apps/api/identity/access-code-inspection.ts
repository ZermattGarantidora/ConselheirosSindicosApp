import { createAccessCodeService } from "./access-code.js";
import { createUserId } from "./authorized-condominium-context.js";
import { createPostgresAccessCodeStore } from "./postgres-access-code-store.js";
import type { IdentityQueryPool } from "./postgres-runtime-query.js";

const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu;

/** A trusted operator command, never a public credential recovery endpoint. */
export function accessCodeInspectionUsers(
  args: readonly string[],
  environment: Readonly<Record<string, string | undefined>>
): readonly string[] {
  if (environment.DEMO_MODE?.trim().toLowerCase() === "true")
    throw new Error("Use o ambiente persistente da conta; o cofre local tem outros códigos.");
  if (args.length) {
    if (args.length !== 2 || args[0] !== "--user-id" || !uuidPattern.test(args[1] ?? ""))
      throw new Error("Informe somente --user-id <UUID da conta existente>.");
    return [args[1]!];
  }
  try {
    const policy: unknown = JSON.parse(environment.ALVITRA_PERSISTENT_EXECUTION_POLICY ?? "null");
    if (
      !policy ||
      typeof policy !== "object" ||
      !("dataPolicyRevision" in policy) ||
      typeof policy.dataPolicyRevision !== "string" ||
      !/synthet|sintet/iu.test(policy.dataPolicyRevision) ||
      !("allowedUserIds" in policy) ||
      !Array.isArray(policy.allowedUserIds) ||
      !policy.allowedUserIds.length ||
      policy.allowedUserIds.length > 100 ||
      policy.allowedUserIds.some((id: unknown) => typeof id !== "string" || !uuidPattern.test(id))
    )
      throw new Error();
    return [...new Set(policy.allowedUserIds as string[])];
  } catch {
    throw new Error("Fora do ambiente sintético, informe --user-id <UUID da conta existente>.");
  }
}

export async function inspectExistingAccessCodes(
  client: IdentityQueryPool,
  secret: string,
  userIds: readonly string[]
): Promise<readonly Readonly<{ userId: string; code?: string }>[]> {
  if (!userIds.length || userIds.length > 100 || userIds.some((id) => !uuidPattern.test(id)))
    throw new Error("Escolha contas existentes explicitamente.");
  const store = createPostgresAccessCodeStore(client);
  const service = createAccessCodeService(store, secret);
  await client.query("BEGIN READ ONLY");
  try {
    await client.query("SET LOCAL ROLE app_runtime");
    await client.query("SET LOCAL statement_timeout = 5000");
    const codes: { userId: string; code?: string }[] = [];
    for (const userId of userIds) {
      const credential = await store.findUserCredential(createUserId(userId));
      if (!credential) {
        codes.push({ userId });
        continue;
      }
      const code = await service.ownCode(credential);
      if (!code) throw new Error("Conta indisponível ou sem código existente.");
      codes.push({ userId, code });
    }
    return codes;
  } finally {
    await client.query("ROLLBACK");
  }
}
