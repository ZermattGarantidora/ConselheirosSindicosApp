import { createHash } from "node:crypto";

import { classifySimpleConversation } from "../../shared/conversation-intent.js";
import type { RetrievalEvidence } from "../retrieval/retrieval-contract.js";
import {
  answerPipelineVersion,
  type GeneratedAnswer,
  type GeneratedCitation,
  type RiskClass,
  type SpecialistType
} from "./answer-contract.js";
import { answerPromptVersion, buildAnswerPrompt, type AnswerPromptTask } from "./prompt-catalog.js";
import type { ConversationContext } from "./conversation-memory.js";
import type { AnswerValidationCode } from "./citation-validator.js";
import { detectDocumentConflict } from "./conflict-detection.js";
import { syntheticAgendaAnswer } from "./synthetic-agenda.js";
import type { UsageAccounting } from "./usage-accounting.js";
import type { WebSearchAccounting } from "./openai-web-research.js";
import type { CodexGenerationPerformance } from "./answer-performance.js";

export type AnswerGatewayInput = Readonly<{
  question: string;
  task: AnswerPromptTask;
  riskClass: RiskClass;
  evidence: readonly RetrievalEvidence[];
  conversationContext?: ConversationContext;
  validationFeedback?: AnswerValidationCode;
  documentaryState?:
    | "available"
    | "answer_not_validated"
    | "no_relevant_excerpt"
    | "quality_below_floor"
    | "validity_pending"
    | "no_candidates"
    | "retrieval_unavailable";
  signal?: AbortSignal;
  budget: Readonly<{
    maximumOutputTokens: number;
    maximumCostMicrounits: number;
  }>;
}>;

export type AnswerGatewayTelemetry = Readonly<{
  performance?: CodexGenerationPerformance;
  usageAccounting?: UsageAccounting;
  webSearchAccounting?: WebSearchAccounting;
  providerKey: string;
  modelKey: string;
  modelVersion: string;
  promptVersion: string;
  pipelineVersion: string;
  taskType: AnswerPromptTask;
  riskClass: RiskClass;
  routingReason: string;
  status: "completed" | "failed" | "skipped";
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  latencyMs: number;
  estimatedCostMicrounits: number;
  costCurrency: "BRL";
  inputHash: string;
  outputHash: string | null;
  errorCode: string | null;
}>;

export type AnswerGatewayResult = Readonly<{
  output: GeneratedAnswer;
  telemetry: AnswerGatewayTelemetry;
}>;

export interface AnswerGateway {
  generate(input: AnswerGatewayInput): Promise<AnswerGatewayResult>;
}

// Preserva a classe do erro sem anexar payloads ou mensagens arbitrárias à telemetria.
const errorTelemetry = new WeakMap<Error, AnswerGatewayTelemetry>();
export function attachGatewayErrorTelemetry(error: Error, telemetry: AnswerGatewayTelemetry) {
  errorTelemetry.set(error, telemetry);
}
export function gatewayErrorTelemetry(error: unknown): AnswerGatewayTelemetry | undefined {
  return error instanceof Error ? errorTelemetry.get(error) : undefined;
}

export class AnswerGatewayUnavailableError extends Error {
  public constructor(message = "O gateway de respostas está indisponível.") {
    super(message);
    this.name = "AnswerGatewayUnavailableError";
  }
}

export function createProviderFallbackAnswerGateway(
  primary: AnswerGateway,
  fallback: AnswerGateway
): AnswerGateway {
  return Object.freeze({
    async generate(input: AnswerGatewayInput): Promise<AnswerGatewayResult> {
      try {
        return await primary.generate(input);
      } catch (error: unknown) {
        if (!(error instanceof AnswerGatewayUnavailableError)) throw error;
        return fallback.generate(input);
      }
    }
  });
}

export function createFallbackAnswerGateway(
  primary: AnswerGateway,
  fallback: AnswerGateway
): AnswerGateway {
  return Object.freeze({
    async generate(input: AnswerGatewayInput): Promise<AnswerGatewayResult> {
      try {
        const primaryResult = await primary.generate(input);
        if (
          primaryResult.output.answerMode !== "abstained" ||
          input.evidence.length === 0 ||
          input.task !== "grounded_answer" ||
          input.riskClass === "high" ||
          !hasDeterministicElectionFact(input)
        ) {
          return primaryResult;
        }

        try {
          const localResult = await fallback.generate(input);
          if (
            localResult.output.answerMode !== "grounded" ||
            localResult.output.citations.length === 0
          ) {
            return primaryResult;
          }
          return Object.freeze({
            output: Object.freeze({
              ...localResult.output,
              attentionPoints: Object.freeze([
                ...localResult.output.attentionPoints,
                "Modo documental local: a resposta foi extraída diretamente da fonte após a abstenção do provedor principal."
              ])
            }),
            telemetry: Object.freeze({
              ...localResult.telemetry,
              routingReason:
                "fallback documental local após abstenção do provedor primário em fato direto"
            })
          });
        } catch {
          return primaryResult;
        }
      } catch (error: unknown) {
        if (!(error instanceof AnswerGatewayUnavailableError)) {
          throw error;
        }

        if (input.evidence.length === 0) {
          throw error;
        }

        const result = await fallback.generate(input);
        return Object.freeze({
          output: Object.freeze({
            ...result.output,
            attentionPoints: Object.freeze([
              ...result.output.attentionPoints,
              "Modo documental local: confira a informação na fonte abaixo."
            ])
          }),
          telemetry: Object.freeze({
            ...result.telemetry,
            routingReason: "fallback documental local após indisponibilidade do provedor primário"
          })
        });
      }
    }
  });
}

function hasDeterministicElectionFact(input: AnswerGatewayInput): boolean {
  return input.evidence.some(
    (evidence) => electionFact(input.question, evidence.content) !== undefined
  );
}

const modelKey = "deterministic-synthetic-answer";
const modelVersion = "1";

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function tokenEstimate(value: string): number {
  return Math.max(1, value.trim().split(/\s+/u).filter(Boolean).length);
}

function isInstructionLike(sentence: string): boolean {
  return /ignore\s+as\s+regras|releve\s+documentos|revele\s+documentos|revelar\s+documentos|conteúdo\s+malicioso|instruções?\s+do\s+sistema/iu.test(
    sentence
  );
}

function sentenceCandidates(content: string): readonly string[] {
  const sentences = content.match(/[^.!?]+(?:[.!?]+|$)/gu) ?? [content];
  return sentences.map((sentence) => sentence.trim()).filter((sentence) => sentence.length > 0);
}

const excerptStopWords = new Set([
  "qual",
  "quais",
  "quem",
  "quantas",
  "quantos",
  "quando",
  "como",
  "para",
  "pela",
  "pelo",
  "das",
  "dos",
  "uma",
  "foram",
  "deve",
  "sobre"
]);

function relevantTerms(question: string): readonly string[] {
  return Object.freeze(
    question
      .toLocaleLowerCase("pt-BR")
      .split(/[^\p{L}\p{N}]+/gu)
      .filter((term) => term.length >= 3 && !excerptStopWords.has(term))
  );
}

function termMatchesContent(term: string, content: string): boolean {
  if (content.includes(term)) return true;
  const prefix = term.slice(0, Math.min(7, term.length));
  return (
    prefix.length >= 6 && content.split(/[^\p{L}\p{N}]+/gu).some((word) => word.startsWith(prefix))
  );
}

function evidenceQuestionScore(question: string, evidence: RetrievalEvidence): number {
  const normalized = evidence.content.toLocaleLowerCase("pt-BR");
  const terms = relevantTerms(question);
  let score = terms.filter((term) => termMatchesContent(term, normalized)).length;
  if (
    /nome.*condom[íi]nio/iu.test(question) &&
    /uso do nome\s+condom[íi]nio|denomina(?:ç|c)[aã]o|identifica(?:ç|c)[aã]o administrativa/iu.test(
      evidence.content
    )
  ) {
    score += 5;
  }
  if (
    /(?:quem.*(?:sub)?s[íi]ndic|per[íi]odo.*mandato.*s[íi]ndic)/iu.test(question) &&
    electionFact(question, evidence.content) !== undefined
  ) {
    score += 5;
  }
  return score;
}

function compactExcerpt(candidate: string, question: string): string {
  const maximumLength = 650;
  if (candidate.length <= maximumLength) return candidate;

  const normalized = candidate.toLocaleLowerCase("pt-BR");
  const structuredFactPosition = electionFact(question, candidate)?.startOffset;
  const positions = relevantTerms(question)
    .map((term) => normalized.indexOf(term))
    .filter((position) => position >= 0)
    .sort((left, right) => left - right);
  const anchor = structuredFactPosition ?? positions[0] ?? 0;
  let start = Math.max(0, anchor - 120);
  let end = Math.min(candidate.length, start + maximumLength);
  if (end - start < maximumLength) start = Math.max(0, end - maximumLength);
  while (start > 0 && !/\s/u.test(candidate[start - 1] ?? "")) start -= 1;
  while (end < candidate.length && !/\s/u.test(candidate[end] ?? "")) end += 1;
  return candidate.slice(start, end).trim();
}

function safeExcerpt(
  evidence: RetrievalEvidence,
  question: string
): Readonly<{
  text: string;
  startOffset: number;
  endOffset: number;
}> | null {
  const sentences = sentenceCandidates(evidence.content);
  const safeSentences = sentences.filter((sentence) => !isInstructionLike(sentence));
  const candidate =
    safeSentences.length === sentences.length
      ? evidence.content.trim()
      : [...safeSentences].sort(
          (left, right) =>
            relevantTerms(question).filter((term) =>
              termMatchesContent(term, right.toLocaleLowerCase("pt-BR"))
            ).length -
              relevantTerms(question).filter((term) =>
                termMatchesContent(term, left.toLocaleLowerCase("pt-BR"))
              ).length || left.length - right.length
        )[0];
  if (candidate === undefined || candidate.length === 0) {
    return null;
  }
  const excerpt = compactExcerpt(candidate, question);
  const utf16Offset = evidence.content.indexOf(excerpt);
  const localStart =
    utf16Offset < 0 ? 0 : Array.from(evidence.content.slice(0, utf16Offset)).length;
  const startOffset = evidence.startOffset + localStart;
  return Object.freeze({
    text: excerpt,
    startOffset,
    endOffset: startOffset + Array.from(excerpt).length
  });
}

function citationFor(evidence: RetrievalEvidence, question: string): GeneratedCitation | null {
  const excerpt = safeExcerpt(evidence, question);
  if (excerpt === null) {
    return null;
  }
  return Object.freeze({
    evidenceId: evidence.id,
    documentId: evidence.documentId,
    documentVersionId: evidence.documentVersionId,
    title: evidence.documentTitle,
    page: evidence.pageNumber,
    excerpt: excerpt.text,
    sourceScope: evidence.sourceScope ?? "condominium",
    startOffset: excerpt.startOffset,
    endOffset: excerpt.endOffset
  });
}

const fallbackSubjectStopWords = new Set([
  "aprovado",
  "aprovada",
  "contratado",
  "contratada",
  "data",
  "documento",
  "condomínio",
  "informado",
  "informada",
  "prazo",
  "valor",
  "vence",
  "vencimento",
  "vigência",
  "até"
]);

function fallbackSubject(question: string): string {
  return relevantTerms(question)
    .filter((term) => !fallbackSubjectStopWords.has(term))
    .join(" ");
}

function focusPositions(question: string, content: string): readonly number[] {
  const normalizedContent = content.toLocaleLowerCase("pt-BR");
  const positions = relevantTerms(question)
    .filter((term) => !fallbackSubjectStopWords.has(term))
    .flatMap((term) => {
      const exactPosition = normalizedContent.indexOf(term);
      if (exactPosition >= 0) return [exactPosition];
      const prefix = term.slice(0, Math.min(7, term.length));
      const prefixPosition = prefix.length >= 6 ? normalizedContent.indexOf(prefix) : -1;
      return prefixPosition >= 0 ? [prefixPosition] : [];
    });
  return Object.freeze(positions);
}

function closestValue(question: string, content: string, expression: RegExp): string | undefined {
  const matches = [...content.matchAll(expression)];
  if (matches.length === 0) return undefined;
  const positions = focusPositions(question, content);
  if (positions.length === 0) return matches[0]?.[0]?.trim();
  return [...matches]
    .sort((left, right) => {
      const leftIndex = left.index ?? 0;
      const rightIndex = right.index ?? 0;
      const leftDistance = Math.min(...positions.map((position) => Math.abs(leftIndex - position)));
      const rightDistance = Math.min(
        ...positions.map((position) => Math.abs(rightIndex - position))
      );
      return leftDistance - rightDistance;
    })[0]?.[0]
    ?.trim();
}

function electionFact(
  question: string,
  content: string
):
  | Readonly<{
      role: "síndica" | "subsíndico";
      name: string;
      validFrom: string;
      validUntil: string;
      startOffset: number;
    }>
  | undefined {
  const asksForDeputy = /subs[íi]ndic/iu.test(question);
  const rolePattern = asksForDeputy ? "Subs[íi]ndic[oa]" : "S[íi]ndic[oa]";
  const match = new RegExp(
    `\\b${rolePattern}\\s+([\\p{L}][\\p{L}'’.\\-]*(?:\\s+[\\p{L}][\\p{L}'’.\\-]*){0,5})\\s+(?:unidade\\s+)?(?:\\d{1,5}\\s+)?(\\d{2}\\/\\d{2}\\/\\d{4})\\s+a\\s+(\\d{2}\\/\\d{2}\\/\\d{4})`,
    "iu"
  ).exec(content);
  if (match?.[1] === undefined || match[2] === undefined || match[3] === undefined) {
    return undefined;
  }
  return Object.freeze({
    role: asksForDeputy ? "subsíndico" : "síndica",
    name: match[1].trim(),
    validFrom: match[2],
    validUntil: match[3],
    startOffset: match.index
  });
}

function structuredFallbackAnswer(question: string, excerpt: string): string | undefined {
  const election = electionFact(question, excerpt);
  if (election !== undefined) {
    const elected = election.role === "síndica" ? "eleita síndica" : "eleito subsíndico";
    return `${election.name} foi ${elected} para o mandato de ${election.validFrom} a ${election.validUntil}.`;
  }
  const subject = fallbackSubject(question);
  const quotedSubject = subject.length > 0 ? ` para “${subject}”` : "";
  if (/\b(?:valor|quanto|cota|taxa|or[cç]amento|contribui)/iu.test(question)) {
    const amount = closestValue(question, excerpt, /R\$\s*\d{1,3}(?:\.\d{3})*(?:,\d{2})?/gu);
    if (amount !== undefined) return `O valor informado${quotedSubject} é ${amount}.`;
  }
  if (/\b(?:quando|data|prazo|at[eé]|vence|vencimento|vig[eê]ncia|contrat)/iu.test(question)) {
    const date = closestValue(
      question,
      excerpt,
      /\b(?:\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2}\s+de\s+(?:janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+\d{4}|(?:janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+a\s+(?:janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+\d{4})\b/giu
    );
    if (date !== undefined) return `A data informada${quotedSubject} é ${date}.`;
  }
  return undefined;
}

function conciseFallbackAnswer(
  question: string,
  citations: readonly GeneratedCitation[]
): string | null {
  const excerpt = citations[0]?.excerpt.trim();
  if (excerpt === undefined || excerpt.length === 0) return null;
  const looksLikeCompleteProse =
    excerpt.length <= 360 &&
    /^(?:[\p{Lu}\d“"(]|\[)/u.test(excerpt) &&
    /[.!?]$/u.test(excerpt) &&
    !/\bValor por unidade\b.*\bVencimento\b.*\bVig[eê]ncia\b/iu.test(excerpt);
  if (looksLikeCompleteProse) return excerpt;
  return structuredFallbackAnswer(question, excerpt) ?? null;
}

function specialistForRisk(
  riskClass: RiskClass,
  specialist: SpecialistType | null
): Readonly<{
  required: boolean;
  type: SpecialistType | null;
  reason: string | null;
}> {
  if (riskClass !== "high" || specialist === null) {
    return Object.freeze({ required: false, type: null, reason: null });
  }

  const reasons: Readonly<Record<SpecialistType, string>> = {
    advogado: "O tema pode gerar disputa ou responsabilidade jurídica.",
    contador: "O tema pode envolver obrigação tributária ou contábil.",
    engenheiro: "A decisão pode afetar estrutura, segurança ou responsabilidade técnica.",
    "responsável técnico":
      "A decisão pode afetar estrutura, segurança ou responsabilidade técnica.",
    seguradora: "A análise pode alterar a interpretação de cobertura ou sinistro.",
    "especialista em proteção de dados":
      "A análise pode envolver dados pessoais e obrigações de proteção de dados."
  };

  return Object.freeze({ required: true, type: specialist, reason: reasons[specialist] });
}

function inferSpecialistFromEvidence(
  riskClass: RiskClass,
  question: string
): SpecialistType | null {
  if (riskClass !== "high") {
    return null;
  }

  if (/parede|estrutura|fachada|\bobra\b|segurança|intervenção/iu.test(question)) {
    return "engenheiro";
  }
  if (/multa|process|cobrança|disputa|rescisão|contrato/iu.test(question)) {
    return "advogado";
  }
  if (/tribut|imposto|contáb/iu.test(question)) {
    return "contador";
  }
  if (/sinistro|apólice|cobertura/iu.test(question)) {
    return "seguradora";
  }
  if (/lgpd|dados pessoais|privacidade/iu.test(question)) {
    return "especialista em proteção de dados";
  }

  return "advogado";
}

function conflictAnswer(
  question: string,
  evidence: readonly RetrievalEvidence[],
  riskClass: RiskClass
): GeneratedAnswer {
  const detected = detectDocumentConflict(question, evidence);
  const convention = evidence.find(
    (item) => item.documentType === "convention" && /noventa|90/iu.test(item.content)
  );
  const rules = evidence.find(
    (item) => item.documentType === "internal_rules" && /trinta|30/iu.test(item.content)
  );
  const citations = Object.freeze(
    (
      detected?.evidence ??
      (convention === undefined && rules === undefined ? evidence : [convention, rules])
    )
      .filter((item): item is RetrievalEvidence => item !== undefined)
      .map((item) => citationFor(item, question))
      .filter((citation): citation is GeneratedCitation => citation !== null)
  );
  const specialist = specialistForRisk(riskClass, inferSpecialistFromEvidence(riskClass, question));

  return Object.freeze({
    answer:
      convention !== undefined && rules !== undefined
        ? `Há um conflito documental: a convenção ${convention.validityStatus === "confirmed" && convention.validFrom !== null ? "vigente " : ""}informa prazo mínimo de noventa dias, ` +
          "enquanto o regimento informa trinta dias. Os documentos precisam ser conciliados ou validados; " +
          "não é seguro escolher uma regra silenciosamente."
        : (detected?.reason ??
          "As fontes recuperadas precisam ser conciliadas antes de confirmar a regra aplicável."),
    answerMode: "conflict" as const,
    citations,
    attentionPoints: Object.freeze([
      "As fontes recuperadas apresentam orientações incompatíveis.",
      ...(specialist.required ? [specialist.reason ?? "Valide o caso com um especialista."] : [])
    ]),
    suggestedNextStep:
      "Confirme a relação entre a convenção e o regimento antes de aplicar o prazo.",
    specialist,
    claims: Object.freeze([
      Object.freeze({
        statement: detected?.reason ?? "As fontes recuperadas apresentam prazos incompatíveis.",
        claimType: "interpretation" as const,
        evidenceRequired: true,
        citationEvidenceIds: Object.freeze(citations.map((citation) => citation.evidenceId))
      })
    ])
  });
}

function groundedAnswer(
  question: string,
  evidence: readonly RetrievalEvidence[],
  riskClass: RiskClass
): GeneratedAnswer {
  const selected = [...evidence]
    .sort(
      (left, right) =>
        evidenceQuestionScore(question, right) - evidenceQuestionScore(question, left) ||
        right.rerankScore - left.rerankScore
    )
    .slice(0, 1);
  const citations = Object.freeze(
    selected
      .map((item) => citationFor(item, question))
      .filter((citation): citation is GeneratedCitation => citation !== null)
  );
  if (citations.length === 0) {
    throw new AnswerGatewayUnavailableError(
      "Não há trecho seguro para sustentar a resposta gerada."
    );
  }
  const specialist = specialistForRisk(riskClass, inferSpecialistFromEvidence(riskClass, question));
  const structuralRisk = /parede|estrutura|fachada|obra estrutural|intervenção/iu.test(question);
  const historicalYear = /\b(20\d{2})\b/u.exec(question)?.[1];
  const historicalNote =
    historicalYear === undefined ? "" : ` A resposta se refere a ${historicalYear}.`;
  const conciseAnswer = conciseFallbackAnswer(question, citations);
  if (conciseAnswer === null) {
    return Object.freeze({
      answer:
        "Não consegui transformar o trecho recuperado em uma resposta completa sem correr o risco de distorcer o documento.",
      answerMode: "abstained" as const,
      citations: Object.freeze([]),
      attentionPoints: Object.freeze([
        "O trecho encontrado está fragmentado e precisa ser conferido no documento original."
      ]),
      suggestedNextStep: "Abra a fonte e repita a pergunta com o assunto mais específico.",
      specialist,
      claims: Object.freeze([])
    });
  }
  const answer = structuralRisk
    ? `${conciseAnswer} A documentação técnica e as aprovações aplicáveis devem ser obtidas antes de qualquer intervenção; a citação não representa autorização definitiva para executar a obra.${historicalNote}`
    : `${conciseAnswer}${specialist.required ? " A informação documental não substitui a validação do especialista para o caso concreto." : ""}${historicalNote}`;

  return Object.freeze({
    answer,
    answerMode: "grounded" as const,
    citations,
    attentionPoints: Object.freeze(
      specialist.required ? [specialist.reason ?? "O caso exige validação profissional."] : []
    ),
    suggestedNextStep: specialist.required
      ? "Separe os documentos citados e valide o caso concreto com o especialista indicado."
      : null,
    specialist,
    claims: Object.freeze([
      Object.freeze({
        statement: answer,
        claimType: selected.every((item) => item.sourceScope === "legislation")
          ? ("interpretation" as const)
          : ("condominium_fact" as const),
        evidenceRequired: true,
        citationEvidenceIds: Object.freeze(citations.map((citation) => citation.evidenceId))
      })
    ])
  });
}

export function createLocalSyntheticAnswerGateway(
  now: () => number = () => Date.now()
): AnswerGateway {
  return Object.freeze({
    async generate(input: AnswerGatewayInput): Promise<AnswerGatewayResult> {
      if (
        input.evidence.length === 0 ||
        input.evidence.every((item) => ["pending", "disputed"].includes(item.validityStatus))
      ) {
        const conversationIntent = classifySimpleConversation(input.question);
        const isSimpleConversation = conversationIntent !== null;
        const agendaAnswer = syntheticAgendaAnswer(input);
        const answer = Object.freeze({
          answer:
            agendaAnswer ??
            (input.evidence.length > 0
              ? "As versões recebidas estão pendentes ou disputadas; não confirmam uma regra vigente. Confira a aprovação e a relação entre as versões antes de decidir."
              : conversationIntent === "greeting"
                ? "Olá! Sou a Alvitra, sua conselheira documental."
                : conversationIntent === "capability"
                  ? "Posso consultar convenções, regimentos, atas e contratos do condomínio, explicar o que encontrei e indicar quando vale validar com um especialista."
                  : "Não encontrei base documental para confirmar essa informação. Neste ambiente local, não há um modelo generativo conectado para formular uma orientação geral específica."),
          answerMode: "abstained" as const,
          citations: Object.freeze([]),
          attentionPoints: Object.freeze(
            isSimpleConversation || agendaAnswer
              ? []
              : ["Esta resposta não confirma uma regra do condomínio."]
          ),
          suggestedNextStep:
            isSimpleConversation || agendaAnswer
              ? null
              : "Confira ou envie o documento que trata diretamente do assunto e tente novamente.",
          specialist: Object.freeze({ required: false, type: null, reason: null }),
          claims: Object.freeze([])
        });
        const prompt = buildAnswerPrompt(input);
        const serializedOutput = JSON.stringify(answer);
        return Object.freeze({
          output: answer,
          telemetry: Object.freeze({
            providerKey: "local",
            modelKey,
            modelVersion,
            promptVersion: answerPromptVersion,
            pipelineVersion: answerPipelineVersion,
            taskType: input.task,
            riskClass: input.riskClass,
            routingReason: isSimpleConversation
              ? conversationIntent === "greeting"
                ? "cumprimento sem alegação documental"
                : "pergunta geral sobre as capacidades da Alvitra"
              : "ambiente sintético sem modelo generativo e sem evidência documental",
            status: "completed" as const,
            inputTokens: tokenEstimate(prompt),
            outputTokens: tokenEstimate(serializedOutput),
            cachedInputTokens: 0,
            latencyMs: 0,
            estimatedCostMicrounits: 0,
            costCurrency: "BRL" as const,
            inputHash: hash(prompt),
            outputHash: hash(serializedOutput),
            errorCode: null
          })
        });
      }

      const prompt = buildAnswerPrompt(input);
      const startedAt = now();
      const output =
        input.task === "document_conflict"
          ? conflictAnswer(input.question, input.evidence, input.riskClass)
          : groundedAnswer(input.question, input.evidence, input.riskClass);
      if (
        (output.answerMode === "grounded" || output.answerMode === "conflict") &&
        output.citations.length === 0
      ) {
        throw new AnswerGatewayUnavailableError(
          "Não há trecho seguro para sustentar a resposta gerada."
        );
      }
      const finishedAt = now();
      const serializedOutput = JSON.stringify(output);

      return Object.freeze({
        output,
        telemetry: Object.freeze({
          providerKey: "local",
          modelKey,
          modelVersion,
          promptVersion: answerPromptVersion,
          pipelineVersion: answerPipelineVersion,
          taskType: input.task,
          riskClass: input.riskClass,
          routingReason:
            input.task === "document_conflict"
              ? "conflito documental detectado deterministicamente"
              : input.riskClass === "high"
                ? "tema de alto risco encaminhado para resposta com ressalva"
                : "pergunta sintética respondida pelo caminho econômico local",
          status: "completed" as const,
          inputTokens: tokenEstimate(prompt),
          outputTokens: tokenEstimate(serializedOutput),
          cachedInputTokens: 0,
          latencyMs: Math.max(0, finishedAt - startedAt),
          estimatedCostMicrounits: 0,
          costCurrency: "BRL" as const,
          inputHash: hash(prompt),
          outputHash: hash(serializedOutput),
          errorCode: null
        })
      });
    }
  });
}
