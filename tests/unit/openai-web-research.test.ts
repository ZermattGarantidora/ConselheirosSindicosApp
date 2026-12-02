import { describe, expect, it, vi } from "vitest";
import {
  createOpenAiWebResearchFromEnvironment,
  createOpenAiWebResearchGateway,
  parseOpenAiWebResearch
} from "../../apps/api/answers/openai-web-research.js";
import {
  gatewayErrorTelemetry,
  type AnswerGatewayInput
} from "../../apps/api/answers/answer-gateway.js";
import { publicWebUrl, webResearchResponse } from "../fixtures/web-research.js";
import { splitMessageText } from "../../apps/web/message-format.js";

const date = new Date("2026-12-01T15:00:00Z");
const input: AnswerGatewayInput = {
  question: "Como aplicar a LGPD em condomínios? CANARIO_PRIVADO 000.000.000-00",
  task: "grounded_answer",
  riskClass: "high",
  evidence: [],
  budget: { maximumOutputTokens: 4000, maximumCostMicrounits: 100_000 }
};
const transport = (value: unknown = webResearchResponse(), status = 200) =>
  vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(value), { status }));

describe("Spec 084 — pesquisa OpenAI publicada", () => {
  it("AC-8412: preserva fontes extras verificadas e limita a doze URLs", () => {
    const response = (count: number) => {
      const data = webResearchResponse();
      const text = Array.from(
        { length: count },
        (_, i) => `Empresa sintética ${i + 1} [${i + 1}].`
      ).join(" ");
      const urls = Array.from(
        { length: count },
        (_, i) => `https://prestador-ficticio.example.com/fonte-${i + 1}`
      );
      data.output[0]!.action!.sources = urls.map((url) => ({ type: "url", url }));
      data.output[1]!.content![0]!.text = text;
      data.output[1]!.content![0]!.annotations = urls.map((url, i) => ({
        type: "url_citation",
        start_index: text.indexOf(`[${i + 1}]`),
        end_index: text.indexOf(`[${i + 1}]`) + `[${i + 1}]`.length,
        url,
        title: "Fonte sintética"
      }));
      return data;
    };
    expect(parseOpenAiWebResearch(response(4), "providers", date)).toContain("Fonte 4");
    expect(() => parseOpenAiWebResearch(response(13), "providers", date)).toThrowError(
      expect.objectContaining({ code: "web_source_limit" })
    );
  });
  it("AC-8412: identidade ignora apenas utm/fragmento e publica URL observada", () => {
    const source = "https://prestador-ficticio.example.com/servicos?id=7&utm_source=openai#servico";
    const data = webResearchResponse(source);
    data.output[1]!.content![0]!.annotations[0]!.url =
      "https://prestador-ficticio.example.com/servicos?id=7&utm_campaign=busca#outra-secao";
    expect(parseOpenAiWebResearch(data, "providers", date)).toContain(`](${source})`);
    for (const different of [
      "https://prestador-ficticio.example.com/outra?id=7",
      "https://prestador-ficticio.example.com/servicos?id=8"
    ]) {
      data.output[1]!.content![0]!.annotations[0]!.url = different;
      expect(() => parseOpenAiWebResearch(data, "providers", date)).toThrow();
    }
  });
  it("AC-8410: truncamento tem diagnóstico específico e conserva tokens sem retry", async () => {
    const data = {
      ...webResearchResponse(),
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" }
    };
    const fetch = transport(data);
    const gateway = createOpenAiWebResearchGateway({ apiKey: "synthetic", fetch });
    const error = await gateway.generate(input).catch((error: unknown) => error);
    expect(error).toMatchObject({ code: "web_output_token_limit" });
    expect(gatewayErrorTelemetry(error)).toMatchObject({
      status: "failed",
      outputTokens: 30,
      errorCode: "web_output_token_limit",
      webSearchAccounting: { estimatedTotalCostUsd: null }
    });
    expect(fetch).toHaveBeenCalledOnce();
  });
  it("AC-8401: habilita produção sem Codex, respeita pausa e não chama provedor no startup", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    try {
      expect(
        createOpenAiWebResearchFromEnvironment({
          APP_ENV: "production",
          OPENAI_API_KEY: "synthetic"
        })
      ).toBeDefined();
      expect(createOpenAiWebResearchFromEnvironment({})).toBeUndefined();
      expect(
        createOpenAiWebResearchFromEnvironment({ OPENAI_WEB_SEARCH_ENABLED: "false" })
      ).toBeUndefined();
      for (const environment of [
        { OPENAI_WEB_SEARCH_ENABLED: "true" },
        {
          OPENAI_WEB_SEARCH_ENABLED: "true",
          OPENAI_API_KEY: "synthetic",
          CODEX_ANSWER_ENABLED: "true"
        },
        {
          OPENAI_WEB_SEARCH_ENABLED: "true",
          OPENAI_API_KEY: "synthetic",
          OPENAI_ANSWER_ENABLED: "false"
        },
        { OPENAI_WEB_SEARCH_ENABLED: "invalid" }
      ])
        expect(() => createOpenAiWebResearchFromEnvironment(environment)).toThrow();
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(() => createOpenAiWebResearchGateway({ apiKey: " " })).toThrow();
    expect(() =>
      createOpenAiWebResearchGateway({ apiKey: "synthetic", timeoutMs: 180_001 })
    ).toThrow();
  });
  it("AC-8402/8403/8406: pesquisa real solicitada recebe apenas tópico público e contabiliza ferramenta", async () => {
    const fetch = transport();
    const gateway = createOpenAiWebResearchGateway({ apiKey: "synthetic", fetch, now: () => date });
    const result = await gateway.generate(input);
    const [url, request] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("https://api.openai.com/v1/responses");
    const body = JSON.parse(String(request!.body));
    expect(body).toMatchObject({
      store: false,
      max_tool_calls: 6,
      max_output_tokens: 4000,
      tool_choice: "required",
      include: ["web_search_call.action.sources"],
      tools: [
        {
          type: "web_search",
          search_context_size: "low",
          external_web_access: true,
          filters: { allowed_domains: ["gov.br", "leg.br", "jus.br"] }
        }
      ]
    });
    expect(body.tools).toHaveLength(1);
    expect(request!.body).not.toContain("CANARIO_PRIVADO");
    expect(request!.body).not.toContain("000.000");
    expect(body).not.toHaveProperty("previous_response_id");
    expect(result.output.answer).toContain(`[Fonte 1](${publicWebUrl})`);
    expect(result.output.answer).toContain("01/12/2026");
    expect(result.telemetry.webSearchAccounting).toMatchObject({
      observedOperations: 1,
      observedSearchCalls: 1,
      estimatedToolCostUsd: 0.01
    });
    expect(result.telemetry.webSearchAccounting!.estimatedTotalCostUsd).toBeGreaterThan(0.01);
    expect(result.output.citations).toEqual([]);
    expect(result.output.answerMode).toBe("abstained");
    expect(
      splitMessageText(result.output.answer).some((segment) => segment.href === publicWebUrl)
    ).toBe(true);
  });
  it("AC-8402: bloqueia contexto privado e tema não suportado antes do transporte", async () => {
    const fetch = transport();
    const gateway = createOpenAiWebResearchGateway({ apiKey: "synthetic", fetch });
    for (const question of [
      "Analise o documento enviado",
      "Não pesquise sobre LGPD",
      "Pesquise na internet sobre CANARIO_PRIVADO"
    ])
      await expect(gateway.generate({ ...input, question })).rejects.toMatchObject({
        code: "web_topic_unsupported"
      });
    await expect(
      gateway.generate({
        ...input,
        conversationContext: {} as NonNullable<AnswerGatewayInput["conversationContext"]>
      })
    ).rejects.toMatchObject({ code: "web_private_context_disallowed" });
    await expect(
      gateway.generate({ ...input, evidence: [{} as AnswerGatewayInput["evidence"][number]] })
    ).rejects.toMatchObject({ code: "web_private_context_disallowed" });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("AC-8403: prestadores usam só município/serviço e preservam filtro oficial", async () => {
    const url = "https://prestador-ficticio.example.com/caixas";
    const fetch = transport(webResearchResponse(url));
    const gateway = createOpenAiWebResearchGateway({ apiKey: "synthetic", fetch });
    const result = await gateway.generate({
      ...input,
      question:
        "Empresas de limpeza de caixa d'água em Pinhais PR. CANARIO_PRIVADO Rua Particular 123"
    });
    const body = JSON.parse(String(fetch.mock.calls[0]![1]!.body));
    expect(body.tools[0]).not.toHaveProperty("filters");
    expect(body.input[0].content).toContain("Não trate a cidade atendida como sede");
    expect(body.input[0].content).toContain("Só identifique sede quando a fonte a identificar");
    expect(body.input[0].content).toContain("até doze fontes");
    expect(body.input[0].content).not.toContain("até três fontes");
    expect(result.telemetry.promptVersion).toBe("public-web-v3");
    expect(body.input[1].content).toContain("Pinhais - PR");
    expect(JSON.stringify(body)).not.toContain("CANARIO_PRIVADO");
    expect(JSON.stringify(body)).not.toContain("Rua Particular");
    expect(result.output.answer).toContain(url);
    expect(() => parseOpenAiWebResearch(webResearchResponse(url), "official", date)).toThrow();
  });
  it.each([
    "http://www.gov.br/fonte",
    "https://localhost/fonte",
    "https://127.0.0.1/fonte",
    "https://www.gov.br.evil.com/fonte",
    "https://user@www.gov.br/fonte",
    "https://www.gov.br:8080/fonte"
  ])("AC-8403: rejeita fonte perigosa/fora da política %s", (url) => {
    expect(() => parseOpenAiWebResearch(webResearchResponse(url), "official", date)).toThrow();
  });
  it.each([
    [
      "status",
      (data: ReturnType<typeof webResearchResponse>) => {
        data.status = "incomplete";
      }
    ],
    [
      "ferramenta ausente",
      (data: ReturnType<typeof webResearchResponse>) => {
        data.output.shift();
      }
    ],
    [
      "ferramenta inesperada",
      (data: ReturnType<typeof webResearchResponse>) => {
        data.output[0]!.type = "function_call";
      }
    ],
    [
      "limite de ferramentas",
      (data: ReturnType<typeof webResearchResponse>) => {
        data.output.unshift(...Array.from({ length: 6 }, () => structuredClone(data.output[0]!)));
      }
    ],
    [
      "fonte ausente",
      (data: ReturnType<typeof webResearchResponse>) => {
        data.output[0]!.action!.sources = [];
      }
    ],
    [
      "URL inventada",
      (data: ReturnType<typeof webResearchResponse>) => {
        data.output[1]!.content![0]!.annotations[0]!.url += "/inventada";
      }
    ],
    [
      "citação ausente",
      (data: ReturnType<typeof webResearchResponse>) => {
        data.output[1]!.content![0]!.annotations = [];
      }
    ],
    [
      "offset inválido",
      (data: ReturnType<typeof webResearchResponse>) => {
        data.output[1]!.content![0]!.annotations[0]!.start_index = -1;
      }
    ],
    [
      "sobreposição",
      (data: ReturnType<typeof webResearchResponse>) => {
        data.output[1]!.content![0]!.annotations.push(data.output[1]!.content![0]!.annotations[0]!);
      }
    ],
    [
      "HTML",
      (data: ReturnType<typeof webResearchResponse>) => {
        data.output[1]!.content![0]!.text += "<script>";
      }
    ],
    [
      "URL manual",
      (data: ReturnType<typeof webResearchResponse>) => {
        data.output[1]!.content![0]!.text += "https://www.gov.br/inventada";
      }
    ]
  ] as const)("AC-8403/8404: recusa protocolo inválido: %s", (_name, mutate) => {
    const data = webResearchResponse();
    mutate(data);
    expect(() => parseOpenAiWebResearch(data, "official", date)).toThrow();
  });
  it("AC-8403: codifica parênteses no link sem inventar a origem e ignora títulos externos", () => {
    const url = publicWebUrl + "(1)";
    const answer = parseOpenAiWebResearch(webResearchResponse(url), "official", date);
    expect(splitMessageText(answer).some((part) => part.href === publicWebUrl + "%281%29")).toBe(
      true
    );
  });
  it.each([400, 401, 403, 429, 500, 503])(
    "AC-8404: HTTP %i falha sem retry e mantém uso conhecido",
    async (status) => {
      const fetch = transport(webResearchResponse(), status);
      const gateway = createOpenAiWebResearchGateway({ apiKey: "synthetic", fetch });
      const error = await gateway.generate(input).catch((error: unknown) => error);
      expect(error).toMatchObject({ code: "web_provider_http_error" });
      expect(gatewayErrorTelemetry(error)).toMatchObject({
        status: "failed",
        webSearchAccounting: { observedOperations: 1 }
      });
      expect(fetch).toHaveBeenCalledOnce();
    }
  );
  it("AC-8404: erro de transporte/JSON e cancelamento não viram sucesso", async () => {
    for (const fetch of [
      vi.fn<typeof globalThis.fetch>(async () => {
        throw new Error("SYNTHETIC-SECRET");
      }),
      vi.fn<typeof globalThis.fetch>(async () => new Response("invalid-json"))
    ]) {
      const gateway = createOpenAiWebResearchGateway({ apiKey: "synthetic", fetch });
      const error = await gateway.generate(input).catch((error: unknown) => error);
      expect(gatewayErrorTelemetry(error)).toMatchObject({
        status: "failed",
        webSearchAccounting: { observedOperations: null, estimatedToolCostUsd: null }
      });
      expect(String(error)).not.toContain("SYNTHETIC-SECRET");
      expect(fetch).toHaveBeenCalledOnce();
    }
    const fetch = transport();
    await expect(
      createOpenAiWebResearchGateway({ apiKey: "synthetic", fetch }).generate({
        ...input,
        signal: AbortSignal.abort()
      })
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("AC-8406: uso desconhecido não é convertido em custo total zero", async () => {
    const data = { ...webResearchResponse(), usage: undefined };
    const result = await createOpenAiWebResearchGateway({
      apiKey: "synthetic",
      fetch: transport(data)
    }).generate(input);
    expect(result.telemetry.usageAccounting!.estimatedCostUsd).toBeNull();
    expect(result.telemetry.webSearchAccounting).toMatchObject({
      estimatedToolCostUsd: 0.01,
      estimatedTotalCostUsd: null
    });
  });
});
