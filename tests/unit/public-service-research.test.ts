import { describe, it, expect, vi } from "vitest";
import {
  publicWebResearchPlan,
  isBareWebResearchRequest,
  publicServiceResearchNeedsLocation,
  resumePublicServiceResearch,
  isPublicServiceLocationQuestion
} from "../../apps/api/answers/public-service-research.js";
import { publicSourceUrl } from "../../apps/shared/demo-web-research.js";
import {
  createDemoWebResearchGateway,
  parseDemoWebResearch
} from "../../apps/api/answers/demo-web-research.js";
import { splitMessageText } from "../../apps/web/message-format.js";
import { serviceCases } from "../../evals/web-service-comparison/protocol.js";
import { buildAnswerPrompt } from "../../apps/api/answers/prompt-catalog.js";
import { validateTaskCoverage } from "../../apps/api/answers/answer-task-context.js";
import { generalAnswer } from "../../apps/api/answers/openai-answer-gateway.js";

const url = "https://prestador-ficticio.example.com/limpeza-caixas";
const events = [
  {
    type: "item.completed",
    item: {
      type: "web_search",
      results: [
        {
          type: "text_result",
          url,
          title: "Empresa fictícia",
          snippet: "Atendimento sintético em Pinhais."
        }
      ]
    }
  },
  {
    type: "item.completed",
    item: {
      type: "agent_message",
      text: JSON.stringify({
        answer:
          "Empresa fictícia anuncia atendimento em Pinhais. Confirme atendimento e documentação antes de contratar [1].",
        sourceUrls: [url]
      })
    }
  },
  { type: "turn.completed" }
]
  .map((item) => JSON.stringify(item))
  .join("\n");

describe("RQ-6504 — descoberta pública de prestadores", () => {
  it.each([
    "Quem limparia a caixa da água do meu condomínio?",
    "Quem limpa a caixa d'água do meu condomínio?",
    "Quem pode limpar a caixa de água do meu condomínio?"
  ])("AC-8415: pedido natural esclarece cidade antes de pesquisar: %s", (question) => {
    expect(publicServiceResearchNeedsLocation(question)).toBe(true);
    expect(publicWebResearchPlan(question)).toBeUndefined();
    const plan = publicWebResearchPlan(resumePublicServiceResearch("Curitiba PR", question)!);
    expect(plan).toEqual({
      sourcePolicy: "providers",
      topic:
        "Empresas de limpeza e higienização de caixas d’água que anunciem atendimento em Curitiba - PR, Brasil."
    });
    expect(plan?.topic).not.toContain("meu condomínio");
  });
  it.each([
    ["São José dos Pinhais PR", "São José dos Pinhais - PR"],
    ["Rio Branco do Sul PR", "Rio Branco do Sul - PR"],
    ["São José SC", "São José - SC"],
    ["Rio Branco AC", "Rio Branco - AC"],
    ["Palmas TO", "Palmas - TO"]
  ])("AC-8413: nome completo %s prevalece sobre prefixos", (location, expected) => {
    const question = `Pesquise empresas de jardinagem em ${location}`;
    expect(publicWebResearchPlan(question)?.topic).toContain(expected);
    expect(publicServiceResearchNeedsLocation(question)).toBe(false);
    expect(
      publicWebResearchPlan(resumePublicServiceResearch(location!, "Indique jardinagem")!)?.topic
    ).toContain(expected);
  });
  it.each([
    "São José dos Pinhais SC",
    "Rio Branco do Sul AC",
    "Palmas",
    "Curitiba SP",
    "Rio Branco AC e Rio Branco do Sul PR",
    "Curitiba PR, Pinhais PR",
    "São José dos Pinhais PR e Curitiba PR"
  ])("AC-8413: UF incorreta/homônimo/múltiplas cidades não escolhem prefixo: %s", (location) => {
    expect(publicWebResearchPlan(`Pesquise empresas de jardinagem em ${location}`)).toBeUndefined();
    expect(
      publicServiceResearchNeedsLocation(`Pesquise empresas de jardinagem em ${location}`)
    ).toBe(true);
  });
  it.each([
    "Não indique empresas de limpeza em Curitiba PR",
    "Não me recomende jardineiros em Curitiba PR",
    "Não quero que você pesquise empresas de jardinagem em Curitiba PR",
    "Não contratar empresas de limpeza em Curitiba PR",
    "Sem indicação de empresas de jardinagem em Curitiba PR",
    "Quais empresas de limpeza foram aprovadas na ata em Curitiba PR?",
    "Quais prestadores de jardinagem constam no regimento em Curitiba PR?",
    "Veja a convenção sobre jardinagem em Curitiba PR",
    "Quais empresas de limpeza aparecem no balancete?"
  ])("AC-8413: recusa/pedido documental não inicia ou retoma pesquisa: %s", (question) => {
    expect(publicWebResearchPlan(question)).toBeUndefined();
    expect(publicServiceResearchNeedsLocation(question)).toBe(false);
    expect(resumePublicServiceResearch("Curitiba PR", question)).toBeUndefined();
  });
  it("AC-8413: respeita serviço excluído sem perder o serviço solicitado", () => {
    const plan = publicWebResearchPlan(
      "Indique empresas de jardinagem em Curitiba PR, sem pintura"
    );
    expect(plan?.topic).toContain("jardinagem");
    expect(plan?.topic).not.toContain("pintura");
  });
  it.each([
    "Sem preferência, indique empresas de jardinagem em Curitiba PR",
    "Pesquise jardinagem em Curitiba PR, sem pressa",
    "Não invente preços: pesquise empresas de jardinagem em Curitiba PR",
    "Pesquise empresas de jardinagem em Curitiba PR, sem contratar ninguém",
    "Pesquise empresas de jardinagem em Curitiba PR, mas não contratar agora"
  ])("AC-8413: restrição de forma não nega pesquisa pedida: %s", (question) => {
    expect(publicWebResearchPlan(question)?.topic).toContain("jardinagem");
  });
  it.each(["manutenção de piscinas", "limpeza de fachadas"])(
    "AC-8413: preserva limpeza de áreas comuns e %s como serviços independentes",
    (second) => {
      const plan = publicWebResearchPlan(
        `Pesquise empresas de limpeza de áreas comuns e ${second} em Curitiba PR`
      );
      expect(plan?.topic).toContain("limpeza de condomínios e áreas comuns");
      expect(plan?.topic).toContain(second);
    }
  );
  it("AC-8413: limpeza especializada não introduz limpeza genérica", () => {
    expect(
      publicWebResearchPlan("Indique limpeza de piscinas em Curitiba PR")?.topic
    ).not.toContain("áreas comuns");
    expect(
      publicWebResearchPlan("Indique limpeza de fachadas em Curitiba PR")?.topic
    ).not.toContain("áreas comuns");
  });
  it("AC-8413: exclusão especializada não exclui a limpeza solicitada", () => {
    const plan = publicWebResearchPlan(
      "Indique empresas de limpeza em Curitiba PR, sem limpeza de fachadas"
    );
    expect(plan?.topic).toContain("limpeza de condomínios e áreas comuns");
    expect(plan?.topic).not.toContain("fachadas");
  });
  it.each(serviceCases)(
    "AC-8408: $id reconhece serviço e município sem exportar texto livre",
    (scenario) => {
      const plan = publicWebResearchPlan(
        scenario.question + " CANARIO_PRIVADO Rua Particular 123 CPF 000.000.000-00"
      );
      expect(plan?.sourcePolicy).toBe("providers");
      expect(plan?.topic).toMatch(
        /(?:Pinhais - PR|Curitiba - PR|São Paulo - SP|Campinas - SP), Brasil\.$/u
      );
      expect(plan?.topic).not.toMatch(/CANARIO|Particular|000\.000|Mostre|Responda/u);
      const expected = [
        "caixas d’água",
        "caixas d’água",
        "caixas d’água",
        "caixas d’água",
        "áreas comuns",
        "áreas comuns",
        "pós-obra",
        "fachadas",
        "garagens",
        "jardinagem",
        "jardinagem",
        "poda",
        "paisagismo",
        "jardinagem",
        "dedetização",
        "piscinas",
        "elevadores",
        "portões",
        "bombas",
        "extintores"
      ];
      expect(plan?.topic).toContain(expected[Number(scenario.id.slice(1)) - 1]);
      if (scenario.id === "W14") expect(plan?.topic).toContain("limpeza de condomínios");
    }
  );
  it.each([
    "jardineiro",
    "faxina",
    "pintura",
    "encanador",
    "eletricista",
    "impermeabilização",
    "conserto de elevador",
    "manutenção de portão automático",
    "recarga de extintor"
  ])("AC-8408: sinônimo %s", (service) => {
    expect(
      publicWebResearchPlan(`Indique empresas de ${service} em Curitiba PR`)?.sourcePolicy
    ).toBe("providers");
  });
  it.each([
    "Indique empresas de jardinagem",
    "Pesquise empresas de limpeza em Palmas",
    "Busque paisagismo em Curitiba PR e Pinhais PR"
  ])("AC-8409: localização insuficiente pede esclarecimento: %s", (question) => {
    expect(publicServiceResearchNeedsLocation(question)).toBe(true);
    expect(publicWebResearchPlan(question)).toBeUndefined();
    const input = {
      question,
      task: "grounded_answer" as const,
      riskClass: "low" as const,
      evidence: [],
      budget: { maximumOutputTokens: 800, maximumCostMicrounits: 0 }
    };
    expect(buildAnswerPrompt(input)).toContain("Pergunte em uma frase em qual cidade e estado");
    expect(() =>
      validateTaskCoverage(input, generalAnswer("Em qual cidade e estado você precisa do serviço?"))
    ).not.toThrow();
    expect(() => validateTaskCoverage(input, generalAnswer("Encontrei três empresas."))).toThrow();
  });
  it("AC-8409: retoma somente uma localidade isolada e intenção anterior incompleta", () => {
    const previous = "Pesquise empresas de limpeza e jardinagem. CANARIO_PRIVADO";
    const resumed = resumePublicServiceResearch("em Curitiba PR.", previous)!;
    expect(publicWebResearchPlan(resumed)?.topic).toContain(
      "limpeza de condomínios e áreas comuns e jardinagem"
    );
    expect(resumed).not.toContain("CANARIO");
    for (const question of [
      "Curitiba PR Rua Particular 123",
      "Palmas",
      "Não pesquise em Curitiba PR",
      "Curitiba PR e Pinhais PR"
    ])
      expect(resumePublicServiceResearch(question, previous)).toBeUndefined();
    for (const old of [
      "Analise o contrato de jardinagem",
      "Não pesquise jardinagem",
      "Empresas de jardinagem em Curitiba PR",
      "Olá"
    ])
      expect(resumePublicServiceResearch("Curitiba PR", old)).toBeUndefined();
    expect(isPublicServiceLocationQuestion("Qual cidade e UF? https://ficticio.example.com")).toBe(
      false
    );
    expect(isPublicServiceLocationQuestion("Qual serviço?")).toBe(false);
  });
  it.each([
    "Indique empresas de limpeza de caixa d’água em Pinhais PR. CANARIO_PRIVADO 000.000.000-00 Rua Particular 123",
    "Tem empresa de higienização de caixas de água em Pinhais-PR?",
    "Procure empresas de limpeza de reservatórios de água em Pinhais.",
    "Me indique se há empresas de limpeza de caixa d'água em Pinhais PR."
  ])("AC-6510: exporta só serviço e município canônicos: %s", (question) => {
    expect(publicWebResearchPlan(question)).toEqual({
      sourcePolicy: "providers",
      topic:
        "Empresas de limpeza e higienização de caixas d’água que anunciem atendimento em Pinhais - PR, Brasil."
    });
  });
  it.each([
    "Indique empresa de limpeza de caixa d'água em Cidade CANARIO_PRIVADO PR.",
    "Indique empresa de limpeza de caixa d'água em Palmas.",
    "Indique empresa de limpeza de caixa d'água perto de mim.",
    "Analise o contrato de limpeza de caixa d'água em Pinhais PR.",
    "Não pesquise empresas de limpeza de caixa d'água em Pinhais PR.",
    "Indique empresa de serviço não identificado em Pinhais PR.",
    "Tem empresa de limpeza de caixa d'água em Curitiba PR e Pinhais PR?"
  ])("AC-6510: localidade insuficiente, documento ou outro serviço não navega: %s", (question) => {
    expect(publicWebResearchPlan(question)).toBeUndefined();
  });
  it("resolve homônimo com UF e preserva pesquisa oficial", () => {
    expect(
      publicWebResearchPlan("Empresa de limpeza de caixa d'água em Palmas TO")?.topic
    ).toContain("Palmas - TO");
    expect(publicWebResearchPlan("Quais são os deveres do síndico?")?.sourcePolicy).toBe(
      "official"
    );
    expect(isBareWebResearchRequest("pesquise na internet")).toBe(true);
    expect(isBareWebResearchRequest("não pesquise na internet")).toBe(false);
    expect(isBareWebResearchRequest("pesquise na internet sobre outro assunto")).toBe(false);
  });
  it("AC-6512: fonte empresarial observada só é aceita na política de prestadores", () => {
    expect(() => parseDemoWebResearch(events, new Date())).toThrow();
    const unobserved = events.split("\n");
    const searchEvent = JSON.parse(unobserved[0]!);
    searchEvent.item.results[0].url = url + "/outra-pagina";
    unobserved[0] = JSON.stringify(searchEvent);
    expect(() => parseDemoWebResearch(unobserved.join("\n"), new Date(), "providers")).toThrow();
    expect(parseDemoWebResearch(events, new Date(), "providers").answer).toContain(
      `[Fonte 1](${url})`
    );
    expect(splitMessageText(`[Fonte 1](${url})`)).toContainEqual({
      text: "Fonte 1",
      bold: false,
      href: url
    });
    expect(
      splitMessageText(`[Contato](https://wa.me/5511000000000)`).some((item) => item.href)
    ).toBe(false);
  });
  it.each([
    "http://empresa.com.br/",
    "https://localhost/",
    "https://127.0.0.1/",
    "https://[::1]/",
    "https://10.0.0.1/",
    "https://empresa.local/",
    "https://empresa.internal/",
    "https://usuario@empresa.com.br/",
    "https://empresa.com.br:8080/",
    "https://wa.me/5511000000000",
    "https://empresa.com.br/checkout",
    "https://empresa.com.br/?token=segredo",
    "https://empresa.com.br/\n"
  ])("AC-6512: recusa link privado ou de ação: %s", (value) => {
    expect(publicSourceUrl(value)).toBeUndefined();
  });
  it("AC-6510/6512: execução recebe só consulta canônica e não relaxa o modo oficial", async () => {
    const run = vi.fn(async (request) => {
      expect(request.input).not.toContain("CANARIO_PRIVADO");
      expect(request.input).not.toContain("000.000");
      expect(request.input).toContain("Pinhais - PR");
      expect(request.args).toContain('tools.web_search={context_size="low"}');
      expect(request.args).toContain("shell_tool");
      return events;
    });
    const gateway = createDemoWebResearchGateway({ run });
    const result = await gateway.generate({
      question:
        "Indique empresa de limpeza de caixa d'água em Pinhais PR CANARIO_PRIVADO 000.000.000-00",
      task: "grounded_answer",
      riskClass: "low",
      evidence: [],
      budget: { maximumOutputTokens: 800, maximumCostMicrounits: 0 }
    });
    expect(result.telemetry.promptVersion).toBe("demo-web-providers-v1");
    expect(result.output.answer).toContain(url);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
