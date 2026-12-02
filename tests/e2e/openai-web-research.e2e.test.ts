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

describe("Spec 084 — conversa com pesquisa hospedada", () => {
  it.each([
    ["Curitiba PR", "Curitiba - PR"],
    ["São José dos Pinhais PR", "São José dos Pinhais - PR"],
    ["Rio Branco do Sul PR", "Rio Branco do Sul - PR"],
    [
      "Curitiba PR",
      "Curitiba - PR",
      "Quem limparia a caixa da água do meu condomínio? CANARIO_PRIVADO",
      "caixas d’água"
    ]
  ])(
    "AC-8409/8413: esclarece %s sem retrieval e retoma só o chat autorizado",
    async (
      city,
      topic,
      question = "Pesquise empresas de jardinagem CANARIO_PRIVADO",
      service = "jardinagem"
    ) => {
      const persistence = createInMemoryAnswerPersistence();
      const search = vi.fn(async () => createRetrievalResult([]));
      const fetch = vi.fn<typeof globalThis.fetch>(async (_url, request) => {
        const body = String(request!.body);
        expect(body).toContain(topic);
        expect(body).toContain(service);
        expect(body).not.toContain("CANARIO_PRIVADO");
        return new Response(
          JSON.stringify(webResearchResponse("https://jardim-ficticio.example.com/servicos"))
        );
      });
      const normal = vi.fn(async () => ({
        output: generalAnswer("Em qual cidade e estado você precisa do serviço?"),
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
      const route = "/v1/condominiums/alameda";
      const headers = { "x-development-user-id": "sindico-demo", "x-alvitra-progress": "web" };
      const chatId = randomUUID(),
        otherChat = randomUUID();
      try {
        for (const id of [chatId, otherChat])
          expect(
            (
              await app.inject({
                method: "POST",
                url: route + "/chats",
                headers,
                payload: { id, title: "Pesquisa sintética" }
              })
            ).statusCode
          ).toBe(201);
        const ask = (id: string, question: string, user = "sindico-demo") =>
          app.inject({
            method: "POST",
            url: route + "/questions",
            headers: { ...headers, "x-development-user-id": user },
            payload: { chatId: id, question }
          });
        const missing = await ask(chatId, question);
        expect(missing.json().answer).toContain("cidade e estado");
        expect(missing.headers["x-alvitra-progress"]).toBeUndefined();
        expect(search).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
        expect((await ask(chatId, city!, "sem-associacao")).statusCode).toBe(403);
        await ask(otherChat, city!);
        expect(fetch).not.toHaveBeenCalled();
        const resumed = await ask(chatId, city!);
        expect(resumed.headers["x-alvitra-progress"]).toBe("internet");
        expect(resumed.json().body.answer).toContain("jardim-ficticio");
        expect(fetch).toHaveBeenCalledOnce();
      } finally {
        await app.close();
      }
    }
  );
  it("AC-8402/8405/8406: progresso, journal, isolamento, retomada e recibo sem contexto privado", async () => {
    const persistence = createInMemoryAnswerPersistence();
    const search = vi.fn(async () => createRetrievalResult([]));
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, request) => {
      expect(request!.body).not.toContain("CANARIO_PRIVADO");
      expect(JSON.parse(String(request!.body)).max_output_tokens).toBe(4000);
      return new Response(JSON.stringify(webResearchResponse()));
    });
    const normal = vi.fn(async () => ({
      output: generalAnswer("Orientação geral sintética."),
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
            payload: { id: chatId, title: "Pesquisa sintética" }
          })
        ).statusCode
      ).toBe(201);
      const payload = {
        chatId,
        question: "Como aplicar a LGPD em condomínios? CANARIO_PRIVADO",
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
        "Não pesquise na internet sobre LGPD",
        "Analise a convenção enviada",
        "Não indique empresas de limpeza em Curitiba PR",
        "Quais empresas de limpeza foram aprovadas na ata em Curitiba PR?"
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
      const retrieved = search.mock.calls.length;
      await app.inject({
        method: "POST",
        url: route + "/questions",
        headers,
        payload: { chatId, question: "Quais empresas de limpeza aparecem no balancete?" }
      });
      expect(search.mock.calls.length).toBeGreaterThan(retrieved);
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  });
  it("AC-8404/8406: falha do provedor fica explícita e conserva recibo desconhecido sem fallback", async () => {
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
        payload: { question: "Quais os deveres do síndico?" }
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
