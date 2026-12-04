import assert from "node:assert/strict";

export const observedSqlConfirmation = "synthetic-local-only";
export const combinedSqlConfirmation = "synthetic-combined-ci-only";

/** Guarda pura: nenhum arquivo, processo, socket ou banco é acessado aqui. */
export function parseObservedConsumptionRehearsal(
  args: readonly string[],
  environment: Readonly<Record<string, string | undefined>>
): Readonly<{ includeLargeOriginals: boolean; adminUrl: URL }> {
  const includeLargeOriginals = args.includes("--include-large-originals");
  assert.deepEqual(
    [...args].sort(),
    includeLargeOriginals
      ? ["--confirm-synthetic-local", "--include-large-originals"].sort()
      : ["--confirm-synthetic-local"]
  );
  assert.equal(environment.OBSERVED_CONSUMPTION_SQL_CONFIRMATION, observedSqlConfirmation);
  if (includeLargeOriginals) {
    assert.equal(
      environment.COMBINED_DOCUMENT_CONSUMPTION_SQL_CONFIRMATION,
      combinedSqlConfirmation
    );
    assert.equal(environment.LARGE_ORIGINALS_SQL_CONFIRMATION, "synthetic-ci-only");
  }
  const adminUrl = new URL(environment.OBSERVED_CONSUMPTION_SQL_ADMIN_URL ?? "");
  assert.ok(["postgres:", "postgresql:"].includes(adminUrl.protocol));
  assert.equal(adminUrl.hostname, "127.0.0.1");
  assert.equal(adminUrl.pathname, "/postgres");
  assert.equal(decodeURIComponent(adminUrl.username), "postgres");
  assert.equal(adminUrl.search, "");
  assert.equal(adminUrl.hash, "");
  return Object.freeze({ includeLargeOriginals, adminUrl });
}
