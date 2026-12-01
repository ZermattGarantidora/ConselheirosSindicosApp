import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createApi } from "../../apps/api/app/create-api.js";
import { createDevelopmentIdentityRepository } from "../../apps/api/identity/development-identity-repository.js";
import { createAnswerUseCase } from "../../apps/api/answers/answer-use-case.js";
import { createInMemoryAnswerPersistence } from "../../apps/api/answers/in-memory-answer-persistence.js";
import { createOpenAiWebResearchGateway } from "../../apps/api/answers/openai-web-research.js";
import { generalAnswer } from "../../apps/api/answers/openai-answer-gateway.js";
import { createAnswerTelemetry } from "../unit/answer-use-case.test-support.js";
import { createRetrievalResult } from "../unit/answer-fixtures.js";
import { publicWebUrl, webResearchResponse } from "../fixtures/web-research.js";

describe("Spec 084 - conversa com pesquisa hospedada", () => {
  it("AC-8402/8305/8306: progresso, journal, isolamento, retomada e recibo sem contexto privado", async () => {
    const persistence = createInMemoryAnswerPersistence();
    const search = vi.fn(async () => createRetrievalResult([]));
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, request) => {
      expect(request!.body).not.toContain("CANARIO_PRIVADO");
      return new Response(JSON.stringify(webResearchResponse()));
    });
    const normal = vi.fn(async () => ({
      output: generalAnswer("Orienta??o geral sint?tica."),
      telemetry: createAnswerTelemetry()
    }));
    const app = createApi({
      membershipRepository: createDevelopmentIdentityRepository(),
      answerUseCase: createAnswerUseCase({
        retriever: { search },
        gateway: { generate: normal },
        webResearchGateway: createOpenAiWebResearchGateway({ apiKey: "synthetic", fetch }),
        persistence
      })
    });
    const chatId = randomUUID();
    const route = "/v1/condominiums/alameda";
    const headers = { "x-development-user-id": "sindico-demo", "x-alvitra-progress": "web" };
    try {
      expect(
        (
          await app.inject({
            method: "POST",
            url: route + "/chats",
            headers,
            payload: { id: chatId, title: "Pesquisa sint?tica" }
          })
        ).statusCode
      ).toBe(201);
      const payload = {
        chatId,
        question: "Como aplicar a LGPD em condom?nios? CANARIO_PRIVADO",
        idempotencyKey: randomUUID()
      };
      const ask = (user = "sindico-demo") =>
        app.inject({
          method: "POST",
          url: route + "/questions",
          headers: {
            ...headers,
            "x-development-user-id": user,
            "idempotency-key": payload.idempotencyKey
          },
          payload
        });
      const first = await ask();
      expect(first.headers["x-alvitra-progress"]).toBe("internet");
      expect(first.json().body).toMatchObject({ answerMode: "abstained", riskClass: "high" });
      expect(first.json().body.answer).toContain(`[Fonte 1](${publicWebUrl})`);
      const replay = await ask();
      expect(replay.headers["x-alvitra-progress"]).toBeUndefined();
      expect(replay.json().answerId).toBe(first.json().body.answerId);
      expect((await ask("sem-associacao")).statusCode).toBe(403);
      expect((await ask("morador-alameda-demo")).statusCode).toBe(404);
      expect(fetch).toHaveBeenCalledOnce();
      expect(search).not.toHaveBeenCalled();
      const messages = await app.inject({ url: route + "/chats/" + chatId + "/messages", headers });
      expect(messages.statusCode).toBe(200);
      expect(messages.body).toContain("CANARIO_PRIVADO");
      expect(messages.body).toContain(publicWebUrl);
      expect(messages.body).not.toContain("Pesquisando na internet");
      const event = persistence
        .listAuditEvents()
        .find((event) => event.eventType === "answer_created")!;
      expect(event.metadata.memoryReplaySafe).toBe(false);
      expect(JSON.parse(String(event.metadata.providerAccountingReceipts))[0]).toMatchObject({
        webSearchAccounting: { observedSearchCalls: 1, estimatedToolCostUsd: 0.01 }
      });
      const continued = await app.inject({
        method: "POST",
        url: route + "/questions",
        headers,
        payload: { chatId, question: "pesquise na internet" }
      });
      expect(continued.headers["x-alvitra-progress"]).toBe("internet");
      expect(fetch).toHaveBeenCalledTimes(2);
      for (const question of [
        "N?o pesquise na internet sobre LGPD",
        "Analise a conven??o enviada"
      ]) {
        const response = await app.inject({
          method: "POST",
          url: route + "/questions",
          headers,
          payload: { chatId, question }
        });
        expect(response.headers["x-alvitra-progress"]).toBeUndefined();
      }
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  });
  it("AC-8404/8306: falha do provedor fica expl?cita e conserva recibo desconhecido sem fallback", async () => {
    const persistence = createInMemoryAnswerPersistence();
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new Error("synthetic-failure");
    });
    const normal = vi.fn();
    const app = createApi({
      membershipRepository: createDevelopmentIdentityRepository(),
      answerUseCase: createAnswerUseCase({
        retriever: { search: vi.fn() },
        gateway: { generate: normal },
        webResearchGateway: createOpenAiWebResearchGateway({ apiKey: "synthetic", fetch }),
        persistence
      })
    });
    try {
      const response = await app.inject({
        method: "POST",
        url: "/v1/condominiums/alameda/questions",
        headers: { "x-development-user-id": "sindico-demo", "x-alvitra-progress": "web" },
        payload: { question: "Quais os deveres do s?ndico?" }
      });
      expect(response.json().body.answerMode).toBe("failed");
      expect(fetch).toHaveBeenCalledOnce();
      expect(normal).not.toHaveBeenCalled();
      const event = persistence
        .listAuditEvents()
        .find((event) => event.eventType === "answer_failed")!;
      expect(JSON.parse(String(event.metadata.providerAccountingReceipts))[0]).toMatchObject({
        status: "failed",
        webSearchAccounting: { estimatedToolCostUsd: null, estimatedTotalCostUsd: null }
      });
    } finally {
      await app.close();
    }
  });
});
