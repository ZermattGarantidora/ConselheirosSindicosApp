import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("diagnóstico de inicialização do worker", () => {
  it.each([
    ["configuration", { DEMO_MODE: "true" }],
    ["document_policy", { ALVITRA_HOSTED_DOCUMENT_POLICY: "synthetic-private-marker" }]
  ] as const)("encerra com diagnóstico restrito à etapa %s", (stage, overrides) => {
    const child = spawnSync(process.execPath, ["--import", "tsx", "apps/api/worker/main.ts"], {
      env: { DATABASE_URL: "postgresql://synthetic@127.0.0.1:1/fixture", ...overrides },
      encoding: "utf8",
      timeout: 10000
    });
    expect(child.error).toBeUndefined();
    expect(child.status).toBe(1);
    expect(child.stdout).toBe("");
    expect(JSON.parse(child.stderr)).toEqual({ code: "worker_start_failed", stage });
  });
});
