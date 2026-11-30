import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
const environment: Record<string, string> = {};
for (const key of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"])
  if (process.env[key]) environment[key] = process.env[key]!;
describe("Spec 079 — guarda do ensaio PostgreSQL", () => {
  it.each([
    { PILOT_RECOVERY_ADMIN_URL: "postgresql://synthetic:synthetic@127.0.0.1:5432/postgres" },
    {
      PILOT_RECOVERY_CONFIRMATION: "synthetic-local-only",
      PILOT_RECOVERY_ADMIN_URL: "postgresql://synthetic:synthetic@example.invalid:5432/postgres"
    },
    {
      PILOT_RECOVERY_CONFIRMATION: "synthetic-local-only",
      PILOT_RECOVERY_ADMIN_URL: "postgresql://postgres:synthetic@127.0.0.1:5432/postgres",
      PILOT_RECOVERY_DOCKER_CONTAINER: "unapproved"
    }
  ])("recusa entrada não autorizada antes de criar banco ou conectar", async (extra) => {
    const result = await promisify(execFile)(
      process.execPath,
      ["scripts/run-tsx.mjs", "scripts/verify-visual-ledger-postgres.ts"],
      { env: { ...environment, ...extra }, windowsHide: true, timeout: 10000 }
    ).then(
      () => null,
      (error) => ({
        code: error.code,
        stdout: error.stdout as string,
        stderr: error.stderr as string
      })
    );
    expect(result).not.toBeNull();
    expect(result!.code).toBe(1);
    expect(result!.stdout).toBe("");
    expect(JSON.parse(result!.stderr.trim())).toMatchObject({
      code: "pilot_visual_postgres_failed",
      phase: "guards",
      providerCalls: 0,
      activationAuthorized: false
    });
    expect(result!.stderr).not.toContain("postgresql:");
  });
});
