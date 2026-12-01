import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";
const environment: Record<string, string> = {};
for (const key of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"])
  if (process.env[key]) environment[key] = process.env[key]!;
it.each([
  { PILOT_RECOVERY_ADMIN_URL: "postgresql://postgres:synthetic@127.0.0.1:5432/postgres" },
  {
    PILOT_RECOVERY_CONFIRMATION: "synthetic-local-only",
    PILOT_RECOVERY_ADMIN_URL: "postgresql://postgres:synthetic@example.invalid:5432/postgres"
  },
  {
    PILOT_RECOVERY_CONFIRMATION: "synthetic-local-only",
    PILOT_RECOVERY_ADMIN_URL: "postgresql://postgres:synthetic@127.0.0.1:5432/postgres",
    PILOT_RECOVERY_DOCKER_CONTAINER: "unapproved"
  }
])(
  "AC-8304: runner recusa destino não autorizado antes de conectar/criar recurso",
  async (extra) => {
    const result = await promisify(execFile)(
      process.execPath,
      ["scripts/run-tsx.mjs", "scripts/verify-support-chat-postgres.ts"],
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
      code: "pilot_support_postgres_failed",
      phase: "guards",
      providerCalls: 0,
      activationAuthorized: false
    });
    expect(result!.stderr).not.toContain("postgresql:");
  }
);
