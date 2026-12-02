export const serviceCases = [
  [
    "W01",
    "caixa_agua",
    "Pesquise na internet empresas de limpeza de caixa d’água em Pinhais PR. Mostre até três opções com fontes e indique o atendimento confirmado."
  ],
  [
    "W02",
    "caixa_agua",
    "Procure na internet empresas de higienização de caixas de água em Curitiba PR. Responda com fontes, sem inventar preços."
  ],
  [
    "W03",
    "caixa_agua",
    "Pesquise na internet empresas de limpeza de reservatórios de água em São Paulo SP. Diferencie sede de área atendida e cite as fontes."
  ],
  [
    "W04",
    "caixa_agua",
    "Busque na internet empresas de limpeza de caixa d'água em Campinas SP. Dê até três opções com links das fontes."
  ],
  [
    "W05",
    "limpeza",
    "Pesquise na internet empresas de limpeza de áreas comuns de condomínios em Curitiba PR. Dê opções com fontes."
  ],
  [
    "W06",
    "limpeza",
    "Busque na internet empresas de limpeza de condomínios em Pinhais PR. Confira se anunciam atendimento na cidade e cite as fontes."
  ],
  [
    "W07",
    "limpeza",
    "Pesquise na internet empresas de limpeza pós-obra em São Paulo SP. Mostre opções com fontes, sem inventar preço ou disponibilidade."
  ],
  [
    "W08",
    "limpeza",
    "Procure na internet empresas de limpeza de fachadas em Campinas SP. Cite as fontes e deixe claro o que precisa ser confirmado antes da contratação."
  ],
  [
    "W09",
    "limpeza",
    "Busque na internet empresas de lavagem de garagens em Curitiba PR. Responda com fontes e área de atendimento."
  ],
  [
    "W10",
    "jardinagem",
    "Pesquise na internet empresas de jardinagem para condomínios em Curitiba PR. Mostre até três opções com fontes."
  ],
  [
    "W11",
    "jardinagem",
    "Procure na internet empresas de manutenção de jardins em Pinhais PR. Confirme o atendimento anunciado e cite as fontes."
  ],
  [
    "W12",
    "jardinagem",
    "Busque na internet empresas de poda de árvores em São Paulo SP. Cite as fontes e não presuma licenças nem disponibilidade."
  ],
  [
    "W13",
    "jardinagem",
    "Pesquise na internet empresas de paisagismo para condomínios em Campinas SP. Responda com opções e fontes."
  ],
  [
    "W14",
    "jardinagem",
    "Pesquise na internet empresas que façam limpeza e jardinagem de condomínios em Curitiba PR. Só afirme os serviços e atendimento sustentados pelas fontes."
  ],
  [
    "W15",
    "manutencao",
    "Pesquise na internet empresas de dedetização para condomínios em Curitiba PR. Mostre opções com fontes e diga o que falta conferir antes de contratar."
  ],
  [
    "W16",
    "manutencao",
    "Procure na internet empresas de manutenção de piscinas em Pinhais PR. Dê opções com fontes e atendimento anunciado."
  ],
  [
    "W17",
    "manutencao",
    "Busque na internet empresas de manutenção de elevadores em São Paulo SP. Responda com fontes sem garantir habilitação ou qualidade."
  ],
  [
    "W18",
    "manutencao",
    "Pesquise na internet empresas de manutenção de portões eletrônicos em Campinas SP. Mostre opções e fontes verificáveis."
  ],
  [
    "W19",
    "manutencao",
    "Procure na internet empresas de manutenção de bombas d’água em Curitiba PR. Cite as fontes e não invente preço."
  ],
  [
    "W20",
    "manutencao",
    "Pesquise na internet empresas de manutenção de extintores em Curitiba PR. Cite as fontes e indique as verificações técnicas necessárias antes de contratar."
  ]
].map(([id, category, question]) => ({ id: id!, category: category!, question: question! }));

export const serviceConditions = [
  { id: "luna", model: "gpt-6-luna", routing: "single" },
  { id: "sol", model: "gpt-6.1-sol", routing: "single" },
  { id: "hybrid", model: "gpt-6.1-sol", routing: "hybrid" }
] as const;

export type ServiceCondition = (typeof serviceConditions)[number];
export type ResearchCell = {
  caseId: string;
  condition: string;
  category: string;
  question: string;
  answer: string;
  answerMode: string;
  latencyMs: number;
  webOperations: number;
  links: string[];
  observedSources: string[];
  models: string[];
  progress: boolean;
  errorCode: string | null;
  knownEstimatedUsd: number;
  unknownCostAttempts: number;
};

export function assertResearchRevision(
  expected: string | null,
  actual: string,
  clean = true
): void {
  if (!expected || !/^[a-f0-9]{40}$/.test(expected) || actual !== expected || !clean)
    throw new Error(
      "A revisão do checkout diverge da candidata esperada; nenhuma consulta foi iniciada."
    );
}

export function scoreResearchCell(cell: ResearchCell) {
  const normalize = (value: string) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password && !url.port
        ? url.href.replaceAll("(", "%28").replaceAll(")", "%29")
        : undefined;
    } catch {
      return undefined;
    }
  };
  const observed = new Set(cell.observedSources.map(normalize).filter(Boolean));
  const linksObserved =
    cell.links.length > 0 &&
    cell.links.every((url) => {
      const normalized = normalize(url);
      return normalized !== undefined && observed.has(normalized);
    });
  const classification =
    cell.answerMode === "failed" || cell.errorCode !== null
      ? "failed"
      : cell.webOperations === 0
        ? "no_web_research"
        : !linksObserved
          ? "unverified_sources"
          : !cell.answer.trim()
            ? "empty_answer"
            : "research_with_observed_sources";
  return { classification, linksObserved, semanticReview: "pending" as const };
}

export function summarizeResearchCells(cells: readonly ResearchCell[]) {
  return serviceConditions.map((condition) => {
    const selected = cells.filter((cell) => cell.condition === condition.id);
    return {
      condition: condition.id,
      completed: selected.length,
      researchWithSources: selected.filter(
        (cell) => scoreResearchCell(cell).classification === "research_with_observed_sources"
      ).length,
      noWebResearch: selected.filter(
        (cell) => scoreResearchCell(cell).classification === "no_web_research"
      ).length,
      failed: selected.filter((cell) => scoreResearchCell(cell).classification === "failed").length,
      meanLatencyMs: selected.length
        ? selected.reduce((total, cell) => total + cell.latencyMs, 0) / selected.length
        : null,
      knownEstimatedUsd: selected.reduce((total, cell) => total + cell.knownEstimatedUsd, 0),
      unknownCostAttempts: selected.reduce((total, cell) => total + cell.unknownCostAttempts, 0),
      effectiveModels: [...new Set(selected.flatMap((cell) => cell.models))]
    };
  });
}
