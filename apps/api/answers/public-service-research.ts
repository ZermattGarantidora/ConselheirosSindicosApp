import { demoWebResearchTopic } from "../../shared/demo-web-research.js";
import { brazilianMunicipalities } from "./brazilian-municipalities.js";

const normalize = (value: string) =>
  value.normalize("NFD").replaceAll(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").trim();
const states = "ac|al|ap|am|ba|ce|df|es|go|ma|mt|ms|mg|pa|pb|pr|pe|pi|rj|rn|rs|ro|rr|sc|sp|se|to";
const municipalities = Object.entries(brazilianMunicipalities).flatMap(([state, names]) =>
  names.split("|").map((name) => {
    const escaped = normalize(name).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const suffix = `(?:\\s*[-,/]?\\s*(${states})\\b)?[.!?\\s]*`;
    return {
      name,
      state,
      anywhere: new RegExp(
        `(?:^|\\b(?:em|para|e|ou)\\s+|\\b(?:empresas?|prestadores?)\\s+de\\s+)${escaped}${suffix}(?=$|[\\s,])`,
        "u"
      ),
      alone: new RegExp(`^(?:em\\s+)?${escaped}${suffix}$`, "u")
    };
  })
);

// Somente rótulos constantes são exportados. Nunca interpolar texto livre da pergunta.
const services = [
  {
    label: "limpeza e higienização de caixas d’água",
    pattern:
      /(?:limpeza|higienizacao).{0,45}(?:caixas? (?:d['’]|de\s+|d\s+)agua|reservatorios? de agua)/u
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
  return municipalities.filter((city) => {
    const match = (alone ? city.alone : city.anywhere).exec(text);
    return match !== null && (!match[1] || match[1].toUpperCase() === city.state);
  });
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
  if (/\b(?:nao|sem)\b.{0,35}(?:pesquis|busc|consult|procur)/u.test(text)) return undefined;
  if (/\b(?:pdfs?|documentos?|arquivos?|contratos?|notas? fiscais?)\b|enviad|anexad/u.test(text))
    return undefined;
  if (
    !/\b(?:empresas?|prestadores?|indique|indicar|recomende|contratar|quem faz|pesquise|pesquisar|busque|buscar|procure|procurar|jardineiros?|encanadores?|eletricistas?)\b/u.test(
      text
    )
  )
    return undefined;
  let selected = services.filter((service) => service.pattern.test(text));
  // Limpeza especializada não vira também um pedido de limpeza geral.
  if (selected.some((service) => service !== services[4] && /limpeza|piscinas/.test(service.label)))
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
  if (/\b(?:nao|sem)\b.{0,35}(?:pesquis|busc|consult|procur)/u.test(text)) return undefined;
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
