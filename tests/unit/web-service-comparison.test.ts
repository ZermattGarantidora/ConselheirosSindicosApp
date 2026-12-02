import { describe, expect, it } from "vitest";
import {
  serviceCases,
  serviceConditions,
  scoreResearchCell,
  summarizeResearchCells,
  assertResearchRevision,
  type ResearchCell
} from "../../evals/web-service-comparison/protocol.js";
const cell: ResearchCell = {
  caseId: "W01",
  condition: "luna",
  category: "caixa_agua",
  question: "Pergunta pública sintética",
  answer: "Resposta pública com fonte.",
  answerMode: "abstained",
  latencyMs: 100,
  webOperations: 1,
  links: ["https://empresa-ficticia.example.com/fonte"],
  observedSources: ["https://empresa-ficticia.example.com/fonte"],
  models: ["gpt-6-luna"],
  progress: true,
  errorCode: null,
  knownEstimatedUsd: 0.01,
  unknownCostAttempts: 0
};
describe("Spec 085 — comparação de serviços", () => {
  it("AC-8506: só aceita a revisão exata do checkout, sem confundir host e candidata", () => {
    const expected = "a".repeat(40);
    expect(() => assertResearchRevision(expected, expected)).not.toThrow();
    for (const candidate of [null, "main", "a".repeat(39), "A".repeat(40)])
      expect(() => assertResearchRevision(candidate, expected)).toThrow();
    expect(() => assertResearchRevision(expected, "b".repeat(40))).toThrow();
    expect(() => assertResearchRevision(expected, expected, false)).toThrow();
  });
  it("AC-8501: mantém exatamente 20 perguntas únicas e 60 células", () => {
    expect(serviceCases).toHaveLength(20);
    expect(new Set(serviceCases.map((item) => item.id)).size).toBe(20);
    expect(new Set(serviceCases.map((item) => item.question)).size).toBe(20);
    expect(serviceCases.length * serviceConditions.length).toBe(60);
    expect(serviceCases.filter((item) => item.category === "jardinagem").length).toBeGreaterThan(0);
  });
  it("AC-8503: ferramenta e URL observada não significam revisão semântica", () => {
    expect(scoreResearchCell(cell)).toEqual({
      classification: "research_with_observed_sources",
      linksObserved: true,
      semanticReview: "pending"
    });
  });
  it("AC-8503: resposta plausível sem web não é pesquisa", () => {
    expect(scoreResearchCell({ ...cell, webOperations: 0 }).classification).toBe("no_web_research");
  });
  it.each([
    { links: [] },
    { links: ["https://outra-fonte.example.com/"] },
    { links: ["javascript:alert(1)"] }
  ])("AC-8503: fonte ausente/inventada/perigosa não passa: %j", ({ links }) => {
    expect(scoreResearchCell({ ...cell, links }).classification).toBe("unverified_sources");
  });
  it("AC-8504: conserva falhas, modelo efetivo e custos desconhecidos", () => {
    const summary = summarizeResearchCells([
      cell,
      {
        ...cell,
        condition: "hybrid",
        models: ["gpt-6.1-sol"],
        answerMode: "failed",
        knownEstimatedUsd: 0,
        unknownCostAttempts: 1
      }
    ]);
    expect(summary[0]).toMatchObject({
      completed: 1,
      researchWithSources: 1,
      knownEstimatedUsd: 0.01
    });
    expect(summary[2]).toMatchObject({
      completed: 1,
      failed: 1,
      unknownCostAttempts: 1,
      effectiveModels: ["gpt-6.1-sol"]
    });
  });
});
