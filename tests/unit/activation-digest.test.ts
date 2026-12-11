import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { activationAttemptDigest } from "../../apps/api/identity/activation-digest.js";

describe("verificação futura de ativação", () => {
  const key = randomBytes(32),
    id = randomUUID();
  it("vincula o verificador ao convite e à chave, com caixa normalizada", () => {
    const attempt = "testar";
    const digest = activationAttemptDigest(key, id, attempt);
    expect(digest).toHaveLength(32);
    expect(activationAttemptDigest(key, id.toUpperCase(), attempt.toUpperCase())).toEqual(digest);
    expect(activationAttemptDigest(key, randomUUID(), attempt)).not.toEqual(digest);
    expect(activationAttemptDigest(randomBytes(32), id, attempt)).not.toEqual(digest);
  });
  it.each([undefined, "", "curto", "comprido", "Árvore", "000000", "ßabcde"])(
    "recusa formato inválido",
    (value) => {
      expect(activationAttemptDigest(key, id, value)).toBeNull();
    }
  );
  it("recusa chave e identificador inválidos", () => {
    expect(() => activationAttemptDigest(Buffer.alloc(2), id, null)).toThrow();
    expect(() => activationAttemptDigest(key, "ausente", null)).toThrow();
  });
});
