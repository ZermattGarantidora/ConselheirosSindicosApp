import { demoWebResearchTopic } from "../../shared/demo-web-research.js";
import { brazilianMunicipalities } from "./brazilian-municipalities.js";

const normalize = (value: string) =>
  value.normalize("NFD").replaceAll(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").trim();
const states = "ac|al|ap|am|ba|ce|df|es|go|ma|mt|ms|mg|pa|pb|pr|pe|pi|rj|rn|rs|ro|rr|sc|sp|se|to";
const municipalities = Object.entries(brazilianMunicipalities).flatMap(([state, names]) =>
  names.split("|").map((name) => ({ name, state }))
);
const municipalitiesByName = new Map<string, typeof municipalities>();
for (const city of municipalities) {
  const name = normalize(city.name);
  municipalitiesByName.set(name, [...(municipalitiesByName.get(name) ?? []), city]);
}
// A alternativa mais longa evita interpretar um prefixo de município composto como outra cidade.
const municipalityNames = [...municipalitiesByName.keys()]
  .sort((left, right) => right.length - left.length)
  .map((name) => name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
  .join("|");
const locationSuffix = `(?:\\s*[-,/]?\\s*(${states})\\b)?[.!?\\s]*`;
const locationInQuestion = new RegExp(
  `(?:^|[,;]\\s*|\\b(?:em|para|e|ou)\\s+|\\b(?:empresas?|prestadores?)\\s+de\\s+)(${municipalityNames})${locationSuffix}(?=$|[\\s,])`,
  "gu"
);
const isolatedLocation = new RegExp(`^(?:em\\s+)?(${municipalityNames})${locationSuffix}$`, "gu");

// Somente rótulos constantes são exportados. Nunca interpolar texto livre da pergunta.
const services = [
  {
    label: "limpeza e higienização de caixas d’água",
    pattern:
      /(?:limpeza|higienizacao|limpar(?:ia)?|limpam?|higienizar).{0,45}(?:caixas?\s+(?:d['’]|d[ae]\s+|d\s+)agua|reservatorios? de agua)/u
  },
  { label: "limpeza pós-obra", pattern: /limpeza.{0,15}pos[ -]?obra/u },
  { label: "limpeza de fachadas", pattern: /limpeza.{0,20}fachadas?/u },
  { label: "limpeza de garagens", pattern: /(?:limpeza|lavagem).{0,20}garage(?:m|ns)/u },
  {
    label: "limpeza de condomínios e áreas comuns",
    pattern: /\b(?:limpeza|conservacao|asseio|faxina)\b/u
  },
  {
    label: "jardinagem e manutenção de jardins",
    pattern: /\bjardinagem\b|jardineir|manutencao.{0,15}jardi(?:m|ns)/u
  },
  { label: "poda de árvores", pattern: /\bpoda\b/u },
  { label: "paisagismo", pattern: /\bpaisagismo\b/u },
  {
    label: "dedetização e controle de pragas",
    pattern: /dedetizacao|desinsetizacao|desratizacao|controle de pragas/u
  },
  {
    label: "manutenção de piscinas",
    pattern: /(?:manutencao|tratamento|limpeza).{0,20}piscinas?/u
  },
  {
    label: "manutenção de elevadores",
    pattern: /(?:manutencao|conserto|reparo).{0,20}elevador(?:es)?/u
  },
  {
    label: "manutenção de portões eletrônicos",
    pattern: /(?:manutencao|conserto|reparo).{0,20}port(?:ao|oes) (?:eletronic|automatic)/u
  },
  {
    label: "manutenção de bombas d’água",
    pattern: /(?:manutencao|conserto|reparo).{0,20}bombas? (?:d['’]|de\s+|d\s+)agua/u
  },
  {
    label: "manutenção de extintores",
    pattern: /(?:manutencao|recarga|inspecao).{0,20}extintor(?:es)?/u
  },
  { label: "pintura predial", pattern: /\bpintura\b/u },
  { label: "serviços de encanamento", pattern: /encanador|encanamento|servicos? hidraulic/u },
  { label: "manutenção elétrica", pattern: /eletricista|manutencao eletrica/u },
  { label: "impermeabilização", pattern: /impermeabilizacao/u }
] as const;

function locations(question: string, alone = false) {
  const text = normalize(question);
  const complete = [...text.matchAll(alone ? isolatedLocation : locationInQuestion)].flatMap(
    (match) =>
      municipalitiesByName
        .get(match[1]!)!
        .filter((city) => !match[2] || match[2].toUpperCase() === city.state)
  );
  return [...new Map(complete.map((city) => [city.state + city.name, city])).values()];
}

const researchRefusal =
  /\b(?:nao|nunca|jamais)\s+(?:(?:me|nos|voce|deve|devera|precisa|preciso|quero|queremos|desejo|autorizo|faca|realize|que|de)\s+){0,4}(?:pesquis|busc|consult|procur|indiqu|indic|recomend)|\bsem\s+(?:pesquis|busc|consult|procur|indic|recomend)/u;
const documentaryReference =
  /\b(?:pdfs?|documentos?|arquivos?|contratos?|notas? fiscais?|atas?|regimentos?|convencao|convencoes|balancetes?)\b|enviad|anexad/u;

function refusesResearch(text: string): boolean {
  return (
    researchRefusal.test(text) ||
    (/\b(?:nao|sem)\s+contrat/u.test(text) &&
      !/\b(?:pesquise|pesquisar|busque|buscar|procure|procurar|consulte|indique|indicar|recomende|quem|quais)\b/u.test(
        text
      ))
  );
}

export function isBareWebResearchRequest(question: string): boolean {
  return /^(?:por favor[, ]+)?(?:pesquise|pesquisar|busque|buscar|procure|consulte)\s+(?:na|a)\s+(?:internet|web)[.!?\s]*$/u.test(
    normalize(question)
  );
}

export function isPublicServiceLocationReply(question: string): boolean {
  return locations(question, true).length === 1;
}

export function publicServiceResearchRequest(question: string) {
  const text = normalize(question);
  if (refusesResearch(text)) return undefined;
  if (documentaryReference.test(text)) return undefined;
  if (
    !/\b(?:empresas?|prestadores?|indique|indicar|recomende|contratar|quem\s+(?:faz|limpa|limparia|pode|poderia|presta|realiza)|pesquise|pesquisar|busque|buscar|procure|procurar|jardineiros?|encanadores?|eletricistas?)\b/u.test(
      text
    )
  )
    return undefined;
  const requestedServices = services.reduce(
    (remaining, service) =>
      remaining.replace(
        new RegExp(
          `\\b(?:sem|exceto|menos)\\s+(?:(?:servicos? de|de|a|o)\\s+)?(?:${service.pattern.source})`,
          "gu"
        ),
        " "
      ),
    text
  );
  let selected = services.filter((service) => service.pattern.test(requestedServices));
  // Limpeza especializada não vira também um pedido de limpeza geral.
  const independentCleaning = selected
    .filter((service) => service !== services[4] && /limpeza|piscinas/.test(service.label))
    .reduce(
      (rest, service) => rest.replace(new RegExp(service.pattern.source, "gu"), " "),
      requestedServices
    );
  if (!services[4].pattern.test(independentCleaning))
    selected = selected.filter((service) => service !== services[4]);
  if (selected.length === 0) return undefined;
  const cities = locations(question);
  return {
    services: selected.map((service) => service.label),
    location: cities.length === 1 ? { name: cities[0]!.name, state: cities[0]!.state } : undefined
  };
}

export function publicServiceResearchNeedsLocation(question: string): boolean {
  const request = publicServiceResearchRequest(question);
  return request !== undefined && request.location === undefined;
}

export const publicServiceClarificationInstruction =
  "Falta uma localização pública inequívoca para buscar prestadores. Pergunte em uma frase em qual cidade e estado a pessoa quer o serviço. Não indique empresas nem diga que pesquisou neste turno.";

export function isPublicServiceLocationQuestion(answer: string): boolean {
  const text = normalize(answer);
  return (
    text.includes("?") &&
    /cidade|municipio|localidade/u.test(text) &&
    /estado|\buf\b/u.test(text) &&
    !/https?:|/u.test(text)
  );
}

/** Só completa intenção anterior com uma resposta que contém exclusivamente cidade/UF. */
export function resumePublicServiceResearch(
  question: string,
  previousQuestion: string
): string | undefined {
  const previous = publicServiceResearchRequest(previousQuestion);
  if (!previous || previous.location) return undefined;
  const cities = locations(question, true);
  if (cities.length !== 1) return undefined;
  return `Indique empresas de ${previous.services.join(" e ")} em ${cities[0]!.name} - ${cities[0]!.state}.`;
}

export function publicWebResearchPlan(
  question: string
): Readonly<{ topic: string; sourcePolicy: "official" | "providers" }> | undefined {
  const text = normalize(question);
  if (refusesResearch(text)) return undefined;
  if (documentaryReference.test(text) && services.some((service) => service.pattern.test(text)))
    return undefined;
  const request = publicServiceResearchRequest(question);
  if (request) {
    if (!request.location) return undefined;
    return {
      sourcePolicy: "providers",
      topic: `Empresas de ${request.services.join(" e ")} que anunciem atendimento em ${request.location.name} - ${request.location.state}, Brasil.`
    };
  }
  const topic = demoWebResearchTopic(question);
  return topic ? { topic, sourcePolicy: "official" } : undefined;
}
