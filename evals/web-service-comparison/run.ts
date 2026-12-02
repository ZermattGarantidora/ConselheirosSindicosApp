import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFile, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  AnswerGateway,
  AnswerGatewayTelemetry
} from "../../apps/api/answers/answer-gateway.js";
import {
  serviceCases,
  serviceConditions,
  scoreResearchCell,
  summarizeResearchCells,
  assertResearchRevision,
  type ResearchCell
} from "./protocol.js";

const baselineRevision = "5c8898f718921a37017d3eab7af32a10ae78e7b1";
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
  incompleteReason: string | null;
  maximumOutputTokens: number;
  citationDiagnostics: { start: unknown; end: unknown; textLength: number; observed: boolean }[];
};
type CellContext = { traces: Trace[]; receipts: AnswerGatewayTelemetry[] };

async function main() {
  const args = process.argv.slice(2);
  if (
    args.some(
      (arg) =>
        !["--execute", "--confirm-public-web"].includes(arg) &&
        !/^--(?:app-root|expected-revision)=/.test(arg)
    )
  )
    throw new Error(
      "Opções: --execute --confirm-public-web --expected-revision=<commit> [--app-root=<diretório>]."
    );
  const baseRevision =
    args.find((arg) => arg.startsWith("--expected-revision="))?.slice(20) ?? null;
  const revision = baseRevision;
  const plan = {
    suite: "web-service-comparison-v1",
    revision,
    baseRevision,
    baselineRevision,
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
  if (!baseRevision || !/^[a-f0-9]{40}$/.test(baseRevision))
    throw new Error("Execução real exige --expected-revision com commit completo.");
  const root = resolve(
    args.find((arg) => arg.startsWith("--app-root="))?.slice(11) || process.cwd()
  );
  let actualRevision: string;
  let cleanCheckout: boolean;
  try {
    const result = await promisify(execFile)("git", ["-C", root, "rev-parse", "HEAD"], {
      timeout: 10_000,
      maxBuffer: 16_384
    });
    actualRevision = result.stdout.trim();
    const status = await promisify(execFile)(
      "git",
      ["-C", root, "status", "--porcelain", "--untracked-files=no"],
      { timeout: 10_000, maxBuffer: 16_384 }
    );
    cleanCheckout = status.stdout.trim() === "";
  } catch {
    throw new Error(
      "Não foi possível confirmar a revisão do checkout; nenhuma consulta foi iniciada."
    );
  }
  assertResearchRevision(baseRevision, actualRevision, cleanCheckout);
  const directory = await mkdtemp(join(tmpdir(), "alvitra-web60-"));
  const runtime = (path: string) => import(pathToFileURL(join(root, "dist", path)).href);
  const originalFetch = globalThis.fetch;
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
  const { createAnswerUseCase } = await runtime("api/answers/answer-use-case.js");
  const { createOpenAiWebResearchFromEnvironment: createWebGateway } = await runtime(
    "api/answers/openai-web-research.js"
  );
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
      error: null,
      incompleteReason: null,
      citationDiagnostics: [],
      maximumOutputTokens: typeof body.max_output_tokens === "number" ? body.max_output_tokens : 0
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
    const incomplete = object(raw.incomplete_details).reason;
    trace.incompleteReason =
      typeof incomplete === "string" && /^[a-z0-9_-]{1,80}$/i.test(incomplete) ? incomplete : null;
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
    trace.citationDiagnostics = list(raw.output)
      .map(object)
      .flatMap((item) => list(item.content).map(object))
      .flatMap((part) =>
        list(part.annotations)
          .map(object)
          .map((annotation) => ({
            start: typeof annotation.start_index === "number" ? annotation.start_index : null,
            end: typeof annotation.end_index === "number" ? annotation.end_index : null,
            textLength: typeof part.text === "string" ? part.text.length : 0,
            observed: trace.sources.includes(String(annotation.url))
          }))
      );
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
        evaluatedRevision: actualRevision,
        hostRevision: process.env.RENDER_GIT_COMMIT ?? null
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
      hostRevision: process.env.RENDER_GIT_COMMIT ?? null,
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
