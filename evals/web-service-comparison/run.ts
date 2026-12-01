import { createHash, randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import { appendFile, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type {
  AnswerGateway,
  AnswerGatewayTelemetry
} from "../../apps/api/answers/answer-gateway.js";
import type * as TypeScript from "typescript";
import {
  serviceCases,
  serviceConditions,
  scoreResearchCell,
  summarizeResearchCells,
  type ResearchCell
} from "./protocol.js";

const revision = "6f2a4e9ce253175a56b7d15a2d81135d5df75547";
const baseRevision = "c834e881f31aa985e18546c8812453e34b6b4b1e";
const sources = [
  {
    path: "apps/api/answers/openai-web-research.ts",
    blob: "994cac2883ccad33a0dbd852b219e3176a18a809"
  },
  { path: "apps/api/answers/answer-use-case.ts", blob: "dc0d0ec117f3b2348fe65585e02e8dad353bbde5" }
];
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
type Trace = {
  model: string;
  effort: string;
  tools: string[];
  status: number;
  responseStatus: string;
  webOperations: number;
  sources: string[];
  error: string | null;
};
type CellContext = { traces: Trace[]; receipts: AnswerGatewayTelemetry[] };

async function main() {
  const args = process.argv.slice(2);
  if (
    args.some(
      (arg) => !["--execute", "--confirm-public-web"].includes(arg) && !/^--app-root=/.test(arg)
    )
  )
    throw new Error("Opções: --execute --confirm-public-web [--app-root=<diretório>].");
  const plan = {
    suite: "web-service-comparison-v1",
    revision,
    baseRevision,
    cases: serviceCases,
    conditions: serviceConditions,
    plannedResponses: 60,
    providerCalls: 0
  };
  if (!args.includes("--execute")) {
    console.log(JSON.stringify({ ...plan, status: "plan_only" }, null, 2));
    return;
  }
  if (!args.includes("--confirm-public-web"))
    throw new Error("Confirme pesquisa pública com --confirm-public-web.");
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error("OPENAI_API_KEY ausente: nenhuma resposta real foi executada.");
  if (process.env.RENDER_GIT_COMMIT && process.env.RENDER_GIT_COMMIT !== baseRevision)
    throw new Error("A base implantada diverge da base registrada; não iniciar bateria mista.");
  const root = resolve(
    args.find((arg) => arg.startsWith("--app-root="))?.slice(11) || process.cwd()
  );
  const directory = await mkdtemp(join(tmpdir(), "alvitra-web60-"));
  const runtime = (path: string) => import(pathToFileURL(join(root, "dist", path)).href);
  const require = createRequire(join(root, "package.json"));
  const ts = require("typescript") as typeof TypeScript;
  const originalFetch = globalThis.fetch;
  const loaded: Record<string, Record<string, unknown>> = {};
  for (const source of sources) {
    const response = await originalFetch(
      `https://raw.githubusercontent.com/ZermattGarantidora/ConselheirosSindicosApp/${revision}/${source.path}`
    );
    if (!response.ok) throw new Error("Não foi possível obter o módulo candidato fixado.");
    const text = await response.text();
    const blob = createHash("sha1")
      .update(`blob ${Buffer.byteLength(text)}\0`)
      .update(text)
      .digest("hex");
    if (blob !== source.blob) throw new Error("Integridade do módulo candidato inválida.");
    const originalLocation = pathToFileURL(
      join(root, "dist", source.path.replace(/^apps\//, "").replace(/\.ts$/, ".js"))
    );
    const compiled = ts
      .transpileModule(text, {
        compilerOptions: { target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.ESNext }
      })
      .outputText.replace(
        /from (["'])(\.[^"']+)\1/g,
        (_match, _quote: string, relative: string) =>
          `from ${JSON.stringify(new URL(relative, originalLocation).href)}`
      );
    const target = join(directory, source.path.split("/").at(-1)!.replace(/\.ts$/, ".mjs"));
    await writeFile(target, compiled);
    loaded[source.path] = await import(pathToFileURL(target).href);
  }
  const { createApi } = await runtime("api/app/create-api.js");
  const { createDevelopmentIdentityRepository } = await runtime(
    "api/identity/development-identity-repository.js"
  );
  const { createInMemoryAnswerPersistence } = await runtime(
    "api/answers/in-memory-answer-persistence.js"
  );
  const { createOpenAiAnswerGatewayFromEnvironment } = await runtime(
    "api/answers/openai-answer-gateway.js"
  );
  const { gatewayErrorTelemetry } = await runtime("api/answers/answer-gateway.js");
  const { createScopedTextRetriever } = await runtime("api/retrieval/text-retrieval.js");
  const { createDevelopmentScopedRetrievalIndex } = await runtime(
    "api/retrieval/development-scoped-retrieval.js"
  );
  const createAnswerUseCase = loaded["apps/api/answers/answer-use-case.ts"]!
    .createAnswerUseCase as (options: Record<string, unknown>) => unknown;
  const createWebGateway = loaded["apps/api/answers/openai-web-research.ts"]!
    .createOpenAiWebResearchFromEnvironment as (environment: NodeJS.ProcessEnv) => AnswerGateway;
  const storage = new AsyncLocalStorage<CellContext>();
  let providerCalls = 0;
  globalThis.fetch = async (url, request) => {
    if (String(url) !== "https://api.openai.com/v1/responses")
      throw new Error("Destino externo não autorizado no executor.");
    const context = storage.getStore();
    if (!context) throw new Error("Chamada de provedor sem célula de avaliação.");
    const body = object(JSON.parse(String(request?.body)));
    const trace: Trace = {
      model: String(body.model),
      effort: String(object(body.reasoning).effort),
      tools: list(body.tools).map((tool) => String(object(tool).type)),
      status: 0,
      responseStatus: "transport_error",
      webOperations: 0,
      sources: [],
      error: null
    };
    context.traces.push(trace);
    providerCalls += 1;
    const response = await originalFetch(url, request);
    trace.status = response.status;
    let raw: Record<string, unknown> = {};
    try {
      raw = object(await response.clone().json());
    } catch {
      /* protocolo será validado pelo gateway */
    }
    trace.responseStatus = typeof raw.status === "string" ? raw.status : "unknown";
    const code = object(raw.error).code;
    trace.error = typeof code === "string" && /^[a-z0-9_-]{1,80}$/i.test(code) ? code : null;
    const calls = list(raw.output)
      .map(object)
      .filter((item) => item.type === "web_search_call");
    trace.webOperations = calls.length;
    trace.sources = calls.flatMap((call) => {
      const action = object(call.action);
      return [...list(action.sources).map((value) => object(value).url), action.url].filter(
        (value): value is string => typeof value === "string" && value.startsWith("https://")
      );
    });
    return response;
  };
  const wrap = (gateway: AnswerGateway): AnswerGateway => ({
    async generate(input) {
      try {
        const result = await gateway.generate(input);
        storage.getStore()!.receipts.push(result.telemetry);
        return result;
      } catch (error) {
        const receipt = gatewayErrorTelemetry(error) as AnswerGatewayTelemetry | undefined;
        if (receipt) storage.getStore()!.receipts.push(receipt);
        throw error;
      }
    }
  });
  const runtimes = serviceConditions.map((condition) => {
    const environment = {
      OPENAI_API_KEY: apiKey,
      OPENAI_ANSWER_ENABLED: "true",
      OPENAI_ANSWER_MODEL: condition.model,
      OPENAI_ANSWER_ROUTING: condition.routing,
      OPENAI_ANSWER_TIMEOUT_MS: "90000",
      OPENAI_WEB_SEARCH_ENABLED: "true",
      CODEX_ANSWER_ENABLED: "false"
    };
    const app = createApi({
      membershipRepository: createDevelopmentIdentityRepository(),
      answerUseCase: createAnswerUseCase({
        retriever: createScopedTextRetriever(createDevelopmentScopedRetrievalIndex([])),
        gateway: wrap(createOpenAiAnswerGatewayFromEnvironment(environment)),
        webResearchGateway: wrap(createWebGateway(environment)),
        persistence: createInMemoryAnswerPersistence()
      })
    });
    return { condition, app };
  });
  const cells: ResearchCell[] = [];
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, "plan.json"),
    JSON.stringify(
      {
        ...plan,
        startedAt: new Date().toISOString(),
        baseRuntime: process.env.RENDER_GIT_COMMIT ?? null
      },
      null,
      2
    )
  );
  console.log("WEB60_DIRECTORY " + directory);
  let interrupted = false;
  try {
    for (const scenario of serviceCases) {
      await Promise.all(
        runtimes.map(async ({ condition, app }) => {
          const context: CellContext = { traces: [], receipts: [] };
          const started = Date.now();
          await storage.run(context, async () => {
            const headers = {
              "x-development-user-id": "sindico-demo",
              "x-alvitra-progress": "web",
              "idempotency-key": randomUUID()
            };
            const chatId = randomUUID();
            await app.inject({
              method: "POST",
              url: "/v1/condominiums/alameda/chats",
              headers,
              payload: { id: chatId, title: "Pesquisa sintética " + scenario.id }
            });
            const response = await app.inject({
              method: "POST",
              url: "/v1/condominiums/alameda/questions",
              headers,
              payload: { chatId, question: scenario.question }
            });
            const envelope = object(response.json());
            const body = typeof envelope.statusCode === "number" ? object(envelope.body) : envelope;
            const answer = typeof body.answer === "string" ? body.answer : "";
            const receipts = context.receipts;
            const costs = receipts.map((receipt) =>
              receipt.webSearchAccounting
                ? receipt.webSearchAccounting.estimatedTotalCostUsd
                : (receipt.usageAccounting?.estimatedCostUsd ?? null)
            );
            const cell: ResearchCell = {
              caseId: scenario.id,
              condition: condition.id,
              category: scenario.category,
              question: scenario.question,
              answer,
              answerMode: typeof body.answerMode === "string" ? body.answerMode : "failed",
              latencyMs: Date.now() - started,
              webOperations: context.traces.reduce((sum, trace) => sum + trace.webOperations, 0),
              links: [...answer.matchAll(/\[[^\]\n]+\]\((https:\/\/[^\s)]+)\)/g)].map(
                (match) => match[1]!
              ),
              observedSources: [...new Set(context.traces.flatMap((trace) => trace.sources))],
              models: [...new Set(context.traces.map((trace) => trace.model))],
              progress: response.headers["x-alvitra-progress"] === "internet",
              errorCode:
                context.traces.find((trace) => trace.status !== 200)?.error ??
                (answer ? null : "no_answer"),
              knownEstimatedUsd: costs.reduce<number>((sum, value) => sum + (value ?? 0), 0),
              unknownCostAttempts: costs.filter((value) => value === null).length
            };
            if (context.traces.some((trace) => [401, 403, 429].includes(trace.status)))
              interrupted = true;
            cells.push(cell);
            await appendFile(
              join(directory, "cells.jsonl"),
              JSON.stringify({
                ...cell,
                score: scoreResearchCell(cell),
                traces: context.traces,
                receipts: receipts.map((receipt) => ({
                  modelKey: receipt.modelKey,
                  status: receipt.status,
                  errorCode: receipt.errorCode,
                  usageAccounting: receipt.usageAccounting,
                  webSearchAccounting: receipt.webSearchAccounting
                }))
              }) + "\n"
            );
            console.log(
              "WEB60_PROGRESS " +
                JSON.stringify({
                  caseId: cell.caseId,
                  mode: cell.condition,
                  model: cell.models,
                  web: cell.webOperations,
                  status: scoreResearchCell(cell).classification,
                  ms: cell.latencyMs,
                  http: context.traces.map((trace) => trace.status)
                })
            );
          });
        })
      );
      if (interrupted) break;
    }
  } finally {
    for (const { app } of runtimes) await app.close();
    globalThis.fetch = originalFetch;
    const summary = {
      suite: plan.suite,
      revision,
      baseRevision,
      completed: cells.length,
      planned: 60,
      interrupted,
      providerCalls,
      conditions: summarizeResearchCells(cells),
      semanticReview: "pending",
      finishedAt: new Date().toISOString()
    };
    await writeFile(join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log("WEB60_SUMMARY " + JSON.stringify(summary));
  }
}

main().catch((error: unknown) => {
  console.error("WEB60_FAILED " + (error instanceof Error ? error.message : "executor_error"));
  process.exitCode = 1;
});
