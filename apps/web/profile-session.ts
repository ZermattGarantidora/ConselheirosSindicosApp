import { developmentIdentityStorageKey, type DevelopmentIdentity } from "./development-identity.js";

export async function readHolderIdentity(
  request: typeof fetch,
  signal: AbortSignal
): Promise<DevelopmentIdentity> {
  const response = await request("/v1/auth/session", { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Sessão de titular indisponível.");
  const { user } = await response.json();
  if (typeof user?.userId !== "string" || !user.userId || typeof user.displayName !== "string")
    throw new Error("Identidade de titular inválida.");
  return user;
}

export async function signOut(
  authMode: "development" | "real",
  storage: Pick<Storage, "removeItem"> | undefined,
  request: typeof fetch = fetch,
  accessCodeEnabled = false
): Promise<void> {
  if (authMode === "real" || accessCodeEnabled) {
    const response = await request(accessCodeEnabled ? "/v1/access/logout" : "/v1/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      signal: AbortSignal.timeout(15_000)
    });
    if (!response.ok) throw new Error("Não foi possível sair da conta. Tente novamente.");
  }
  try {
    storage?.removeItem(developmentIdentityStorageKey);
  } catch {
    // O identificador da entrada antiga é apenas uma lembrança local.
  }
}
