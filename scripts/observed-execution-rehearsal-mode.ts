import assert from "node:assert/strict";

export const observedExecutionSqlConfirmation = "synthetic-execution-binding-only";
/** Pure guard. No dotenv, files, processes, sockets or operational credentials. */
export function parseObservedExecutionRehearsal(
  args: readonly string[],
  environment: Readonly<Record<string, string | undefined>>
): Readonly<{ adminUrl: URL }> {
  assert.deepEqual(args, ["--confirm-synthetic-local"]);
  assert.equal(environment.OBSERVED_EXECUTION_SQL_CONFIRMATION, observedExecutionSqlConfirmation);
  const adminUrl = new URL(environment.OBSERVED_EXECUTION_SQL_ADMIN_URL ?? "");
  assert.ok(["postgres:", "postgresql:"].includes(adminUrl.protocol));
  assert.equal(adminUrl.hostname, "127.0.0.1");
  assert.equal(adminUrl.pathname, "/postgres");
  assert.equal(decodeURIComponent(adminUrl.username), "postgres");
  assert.equal(decodeURIComponent(adminUrl.password), "synthetic-only");
  assert.ok(/^[1-9][0-9]{3,4}$/u.test(adminUrl.port) && Number(adminUrl.port) <= 65535);
  assert.equal(adminUrl.search, "");
  assert.equal(adminUrl.hash, "");
  return Object.freeze({ adminUrl });
}
