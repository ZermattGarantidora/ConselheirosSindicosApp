import Fastify from "fastify";
import type { CreateApiOptions } from "../../apps/api/app/create-api.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  documentTestEnvironment,
  documentTestNow,
  documentTestPolicy
} from "../fixtures/hosted-document-policy.js";

const captured = vi.hoisted(() => ({
  pools: [] as { options: Record<string, unknown>; end: ReturnType<typeof vi.fn> }[],
  api: [] as CreateApiOptions[],
  listen: 0,
  ready: true
}));
vi.mock("pg", () => ({
  Pool: class {
    end = vi.fn(async () => {});
    constructor(options: Record<string, unknown>) {
      captured.pools.push({ options, end: this.end });
    }
    async connect() {
      return {
        async query(sql: string) {
          return {
            rows: sql.includes("AS ready")
              ? [{ ready: captured.ready }]
              : sql.includes("AS allowed")
                ? [{ allowed: true }]
                : []
          };
        },
        release() {}
      };
    }
  }
}));
vi.mock("../../apps/api/app/create-api.js", () => ({
  createApi: (options: CreateApiOptions) => {
    captured.api.push(options);
    const app = Fastify();
    vi.spyOn(app, "listen").mockImplementation(async () => {
      captured.listen++;
      await app.ready();
      return "synthetic-no-listener";
    });
    return app;
  }
}));
import { startServer } from "../../apps/api/app/server.js";
import {
  startContinuousWorkerFromEnvironment,
  startPersistentWorker
} from "../../apps/api/worker/worker.js";
const environment = (): NodeJS.ProcessEnv & { DATABASE_URL: string } => ({
  ...documentTestEnvironment(),
  DATABASE_URL: "postgresql://synthetic:synthetic@synthetic.invalid/synthetic?sslmode=require",
  AUTH_ACCOUNT_SECRET_KEY: "11".repeat(32),
  ACCESS_CODE_SECRET: "22".repeat(32)
});
beforeEach(() => {
  captured.pools = [];
  captured.api = [];
  captured.listen = 0;
  captured.ready = true;
  vi.spyOn(Date, "now").mockReturnValue(documentTestNow);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("Spec 081 — startup documental somente sob manifesto", () => {
  it("AC-8101/8105: API permite anexar foto, mas não cria ledger nem transporte", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const app = await startServer(0, environment());
    try {
      expect(captured.api.at(-1)?.imageUploadsEnabled).toBe(true);
      expect(captured.pools).toHaveLength(2);
      expect(captured.api.at(-1)?.hostedDocumentBatchGateway).toBeUndefined();
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
    expect(captured.pools.every((p) => p.end.mock.calls.length === 1)).toBe(true);
  });
  it("AC-8101: manifesto somente com PDF conserva fotos desabilitadas", async () => {
    const env = environment();
    env.ALVITRA_HOSTED_DOCUMENT_POLICY = JSON.stringify({
      ...documentTestPolicy,
      documents: documentTestPolicy.documents.map((d) => ({ ...d, mediaType: "application/pdf" }))
    });
    const app = await startServer(0, env);
    try {
      expect(captured.api.at(-1)?.imageUploadsEnabled).toBe(false);
    } finally {
      await app.close();
    }
  });
  it.each([
    { DOCUMENT_WORKER_IN_API: "true" },
    { ALVITRA_HOSTED_DOCUMENT_POLICY: "{" },
    { ALVITRA_PERSISTENT_EXECUTION_POLICY: undefined },
    { DEMO_MODE: "true" }
  ])("AC-8101: configuração positiva inválida não abre pools/listener", async (change) => {
    await expect(startServer(0, { ...environment(), ...change })).rejects.toThrow();
    expect(captured.pools).toHaveLength(0);
    expect(captured.listen).toBe(0);
  });
  it("AC-8105: worker positivo verifica ledger e fecha ambos os pools sem chamar IA ao parar", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const controller = new AbortController();
    controller.abort();
    expect(await startContinuousWorkerFromEnvironment(controller.signal, environment())).toBe(0);
    expect(captured.pools.map((p) => p.options.application_name)).toEqual([
      "alvitra-document-worker",
      "alvitra-hosted-ledger"
    ]);
    for (const pool of captured.pools) {
      expect(pool.options.ssl).toEqual({ rejectUnauthorized: true });
      expect(pool.end).toHaveBeenCalledTimes(1);
    }
    expect(fetch).not.toHaveBeenCalled();
  });
  it("AC-8105: falha do preflight fecha os dois pools e não inicia transferência", async () => {
    captured.ready = false;
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(
      startContinuousWorkerFromEnvironment(new AbortController().signal, environment())
    ).rejects.toThrow("O banco não atende aos controles documentais hospedados.");
    expect(captured.pools).toHaveLength(2);
    expect(captured.pools.every((p) => p.end.mock.calls.length === 1)).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("AC-8105: execução avulsa não oferece atalho para ativar OCR", async () => {
    await expect(startPersistentWorker(environment().DATABASE_URL, environment())).rejects.toThrow(
      "worker contínuo separado"
    );
    expect(captured.pools).toHaveLength(0);
  });
});
