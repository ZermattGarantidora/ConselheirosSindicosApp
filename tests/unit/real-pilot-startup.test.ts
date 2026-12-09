import Fastify from "fastify";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { beforeEach, describe, it, expect, vi } from "vitest";
import type { CreateApiOptions } from "../../apps/api/app/create-api.js";
import { realPilotFixture } from "../fixtures/real-pilot.js";
const captured = vi.hoisted(() => ({
  options: [] as CreateApiOptions[],
  pools: 0,
  allowed: true,
  ready: true,
  loops: 0,
  statements: [] as string[]
}));
vi.mock("pg", () => ({
  Pool: class {
    constructor() {
      captured.pools++;
    }
    async end() {}
    async connect() {
      return {
        release() {},
        async query(sql: string) {
          captured.statements.push(sql);
          return {
            rows: sql.includes("AS ready")
              ? [{ ready: captured.ready }]
              : sql.includes("AS allowed")
                ? [{ allowed: captured.allowed }]
                : sql.includes("AS current")
                  ? [{ current: captured.allowed }]
                  : []
          };
        }
      };
    }
  }
}));
vi.mock("../../apps/api/app/create-api.js", () => ({
  createApi: (options: CreateApiOptions) => {
    captured.options.push(options);
    const app = Fastify();
    vi.spyOn(app, "listen").mockResolvedValue(undefined);
    return app;
  }
}));
vi.mock("../../apps/api/app/server-shutdown.js", () => ({
  registerServerShutdown: () => () => {}
}));
vi.mock("../../apps/api/worker/continuous-worker.js", () => ({
  runContinuousDocumentWorker: async () => {
    captured.loops++;
    return 0;
  }
}));
import { startServer } from "../../apps/api/app/server.js";
import { startRealPilotApi } from "../../apps/api/app/real-pilot-main.js";
import { startRealPilotWorker } from "../../apps/api/worker/real-pilot-main.js";
beforeEach(() => {
  captured.options = [];
  captured.pools = 0;
  captured.allowed = true;
  captured.ready = true;
  captured.loops = 0;
  captured.statements = [];
});
describe("Spec 088 — entry points explícitos e preflight, sem rede", () => {
  it("AC-8801: importação/argumento ausente não inicia serviço nem abre pool", async () => {
    expect(captured.pools).toBe(0);
    await expect(startRealPilotApi([])).rejects.toThrow();
    await expect(startRealPilotWorker([], new AbortController().signal)).rejects.toThrow();
    await expect(startRealPilotApi(["--configuration=relative.json"])).rejects.toThrow();
    expect(captured.pools).toBe(0);
  });
  it("AC-8801/03: liga API real, suporte, relatos, foto e autoria somente após preflight corrente", async () => {
    const f = realPilotFixture(Date.now()),
      environment = {
        ...f.environment,
        DATABASE_URL:
          "postgresql://synthetic:synthetic@synthetic.invalid/synthetic?sslmode=require",
        AUTH_ACCOUNT_SECRET_KEY: "11".repeat(32),
        ACCESS_CODE_SECRET: "22".repeat(32)
      };
    const app = await startServer(3000, environment, { realPilot: f.configuration });
    try {
      const options = captured.options[0]!;
      expect(options.imageUploadsEnabled).toBe(true);
      expect(options.documentAuthoringModel?.enabled).toBe(true);
      expect(options.supportPolicy?.dataPolicyRevision).toBe(f.capabilities.dataPolicyRevision);
      expect(options.supportRecipientUserIds).toEqual(f.capabilities.supportRecipientIds);
      expect(options.feedbackReviewerUserIds).toEqual(f.capabilities.supportRecipientIds);
      expect(await options.supportPolicyAuthorizer!()).toBe(true);
      captured.allowed = false;
      expect(await options.supportPolicyAuthorizer!()).toBe(false);
    } finally {
      await app.close();
    }
    expect(captured.statements.some((s) => s.includes("real_pilot_capabilities_match"))).toBe(true);
  });
  it("AC-8801/03: revisão ausente, destinatário divergente e configuração forjada negam", async () => {
    const f = realPilotFixture(Date.now()),
      environment = {
        ...f.environment,
        DATABASE_URL:
          "postgresql://synthetic:synthetic@synthetic.invalid/synthetic?sslmode=require",
        AUTH_ACCOUNT_SECRET_KEY: "11".repeat(32),
        ACCESS_CODE_SECRET: "22".repeat(32)
      };
    captured.allowed = false;
    await expect(startServer(3000, environment, { realPilot: f.configuration })).rejects.toThrow();
    expect(captured.options).toEqual([]);
    captured.pools = 0;
    await expect(
      startServer(
        3000,
        {
          ...environment,
          ALVITRA_SUPPORT_ENABLED: "true",
          SUPPORT_REVIEWER_USER_IDS: f.capabilities.allowedUserIds[0]
        },
        { realPilot: f.configuration }
      )
    ).rejects.toThrow("destinatários");
    expect(captured.pools).toBe(0);
    await expect(
      startServer(3000, environment, { realPilot: structuredClone(f.configuration) })
    ).rejects.toThrow();
    expect(captured.pools).toBe(0);
  });
  it("AC-8801: API e worker leem arquivo escolhido e o worker só inicia após conferir papéis", async () => {
    const f = realPilotFixture(Date.now()),
      environment = {
        ...f.environment,
        DATABASE_URL:
          "postgresql://synthetic:synthetic@synthetic.invalid/synthetic?sslmode=require",
        AUTH_ACCOUNT_SECRET_KEY: "11".repeat(32),
        ACCESS_CODE_SECRET: "22".repeat(32)
      };
    const directory = await mkdtemp(join(tmpdir(), "alvitra-real-entry-"));
    try {
      const file = join(directory, "configuration.json");
      await writeFile(file, JSON.stringify(f.file));
      const app = await startRealPilotApi([`--configuration=${file}`], environment);
      await app.close();
      expect(
        await startRealPilotWorker(
          [`--configuration=${file}`],
          new AbortController().signal,
          environment
        )
      ).toBe(0);
      expect(captured.loops).toBe(1);
      captured.ready = false;
      await expect(
        startRealPilotWorker([`--configuration=${file}`], new AbortController().signal, environment)
      ).rejects.toThrow("papéis");
      expect(captured.loops).toBe(1);
    } finally {
      expect(resolve(dirname(directory))).toBe(resolve(tmpdir()));
      expect(basename(directory)).toMatch(/^alvitra-real-entry-/u);
      await rm(directory, { recursive: true, force: true });
    }
  });
});
