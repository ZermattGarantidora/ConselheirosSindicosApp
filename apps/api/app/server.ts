import { createHostedAuthoringModel } from "../authoring/hosted-authoring-model.js";
import { createRealPilotAuthoringModel } from "../authoring/real-pilot-authoring-model.js";
import {
  assertRealPilotConfiguration,
  type RealPilotConfiguration
} from "../security/real-pilot-configuration.js";
import {
  assertRealPilotReady,
  createRealPilotAuthorization,
  createRealPilotApiOperationControl
} from "../security/real-pilot-authorization.js";
import { createPostgresObservedOperationBudgetStore } from "../security/postgres-observed-operation-budget-store.js";
import { budgetDigest, serializeBudgetValue } from "../security/operation-budget.js";
import {
  largeDocumentUploadConfiguration,
  createPublishedLargeDocumentUploads
} from "../documents/large-document-startup.js";
import { hostedAuthoringConfiguration } from "../authoring/hosted-authoring-policy.js";
import {
  resolveAuthorizedCondominiumContext,
  AccessDeniedError
} from "../identity/authorized-condominium-context.js";
import { createCondominiumId } from "../core/condominium-scope.js";
import { createPostgresSupportChatStore } from "../support/postgres-support-chat.js";
import {
  supportRecipientsFromEnvironment,
  assertSupportChatReady
} from "../support/support-startup.js";
import { Pool } from "pg";
import { createAccessCodeService } from "../identity/access-code.js";
import { createLocalAccessCodeService } from "../identity/local-access-code-store.js";
import { createPostgresAccessCodeStore } from "../identity/postgres-access-code-store.js";
import { hostedDocumentPolicyConfiguration } from "../security/hosted-document-policy.js";
import { createRuntimeIdentityQueryPool } from "../identity/postgres-runtime-query.js";
import { createPostgresConversationStore } from "../answers/postgres-conversation-store.js";
import { createPostgresMessageFeedbackStore } from "../answers/postgres-message-feedback-store.js";
import { feedbackRecipient, feedbackReviewers } from "../answers/message-feedback.js";
import { createPostgresDocumentAnalysisReader } from "../analysis/document-analysis-reader.js";

import { createLocalSyntheticAnswerGateway } from "../answers/answer-gateway.js";
import { createAnswerService } from "../answers/answer-service.js";
import { createAnswerUseCase } from "../answers/answer-use-case.js";
import { createLocalExtractiveGateway } from "../answers/local-extractive-gateway.js";
import { createOpenAiAnswerGatewayFromEnvironment } from "../answers/openai-answer-gateway.js";
import {
  createCodexAnswerGatewayFromEnvironment,
  createCodexDocumentBatchGatewayFromEnvironment,
  type CodexDiagnostic
} from "../answers/codex-answer-gateway.js";
import { createInMemoryAnswerPersistence } from "../answers/in-memory-answer-persistence.js";
import { createPostgresAnswerPersistence } from "../answers/postgres-answer-persistence.js";
import { chatSessionConnectionString } from "../answers/chat-session-connection.js";
import { createApi } from "./create-api.js";
import { createPostgresChatRepository } from "../chats/postgres-chat-repository.js";
import { createPostgresDocumentUploadRepository } from "../documents/postgres-document-upload-repository.js";
import { createScopedPostgresDocumentProcessor } from "../documents/postgres-document-processing-repository.js";
import { createDevelopmentDocumentMemory } from "../documents/development-document-memory.js";
import type { RegisteredDocument } from "../documents/document-catalog.js";
import { createDevelopmentDocumentUploadRepository } from "../documents/development-document-upload-repository.js";
import { createPostgresPrivateDocumentStorage } from "../documents/postgres-private-document-storage.js";
import { createPostgresDocumentRetentionRepository } from "../documents/postgres-document-retention-repository.js";
import { createHostedDocumentProcessingAdapters } from "../documents/hosted-document-processing.js";
import {
  assertPersistentRuntimeReady,
  createPersistentApiOperationControl,
  persistentExecutionConfiguration
} from "../security/persistent-execution.js";
import { persistentDatabaseConfiguration } from "../security/persistent-database.js";
import {
  assertObservedExecutionReady,
  createObservedApiOperationControl,
  observedApiExecutionConfiguration,
  type ObservedApiRuntimeInput
} from "../security/observed-execution.js";
import {
  createDevelopmentDocumentSourceReader,
  createPostgresDocumentSourceReader
} from "../documents/document-source.js";
import { createDevelopmentIdentityRepository } from "../identity/development-identity-repository.js";
import { createPostgresMembershipRepository } from "../identity/postgres-identity-repository.js";
import { createPostgresAccountAuth } from "../identity/postgres-account-auth.js";
import { createAccountActionDeliveryFromEnvironment } from "../identity/account-action-delivery.js";
import { createAccountSecretCipherFromEnvironment } from "../identity/account-security.js";
import {
  createPostgresAccountSecurity,
  createActivatedHolderSecurity
} from "../identity/postgres-account-security.js";
import { createPostgresCondominiumDirectory } from "../identity/postgres-condominium-directory.js";
import { createPostgresCondominiumProfileRepository } from "../identity/postgres-condominium-profile.js";
import { createInMemoryCondominiumProfileRepository } from "../identity/in-memory-condominium-profile.js";
import type { CondominiumProfile } from "../identity/condominium-profile.js";
import { createGoogleOAuthFromEnvironment } from "../identity/google-oauth.js";
import { createPostgresAnswerTraceStore } from "../answers/postgres-answer-trace-store.js";
import {
  createDevelopmentScopedRetrievalIndex,
  developmentChunks
} from "../retrieval/development-scoped-retrieval.js";
import { createPostgresScopedRetrievalIndex } from "../retrieval/postgres-scoped-retrieval.js";
import { developmentRetrievalFixtures } from "../retrieval/development-retrieval-fixtures.js";
import { createScopedTextRetriever } from "../retrieval/text-retrieval.js";
import { drainProcessingQueue } from "../worker/processing-worker.js";
import { createPostgresProcessingJobQueue } from "../worker/postgres-processing-job-queue.js";
import { registerWebAssets } from "./web-assets.js";
import { canonicalOriginFromEnvironment, registerCanonicalOrigin } from "./canonical-origin.js";
import { createDemoWorkAdmission } from "../operations/demo-work-admission.js";
import { startMemoryDiagnostics } from "../operations/memory-diagnostics.js";
import { createVerifiedLegalLibrary } from "../legislation/verified-legal-library.js";
import { createDemoWebResearchFromEnvironment } from "../answers/demo-web-research.js";
import { createOpenAiWebResearchFromEnvironment } from "../answers/openai-web-research.js";
import { createPostgresLegalCopyReader } from "../legislation/postgres-legal-copy-reader.js";

function attachMemoryDiagnostics(
  app: ReturnType<typeof createApi>,
  environment: NodeJS.ProcessEnv
): void {
  if (environment.APP_ENV?.trim().toLowerCase() !== "production") return;
  let stop: (() => void) | undefined;
  app.addHook("onListen", async () => {
    stop = startMemoryDiagnostics();
  });
  app.addHook("onClose", async () => {
    stop?.();
  });
}

function publishedWebDirectory(environment: NodeJS.ProcessEnv): string | undefined {
  const value = environment.WEB_DIST_DIR?.trim();
  return value === undefined || value.length === 0 ? undefined : value;
}

function listeningHost(environment: NodeJS.ProcessEnv): string {
  return environment.APP_ENV?.trim().toLowerCase() === "production" ? "0.0.0.0" : "127.0.0.1";
}

function listeningPort(fallbackPort: number, environment: NodeJS.ProcessEnv): number {
  const value = Number(environment.PORT);
  return Number.isInteger(value) && value > 0 && value <= 65_535 ? value : fallbackPort;
}

function logCodexDiagnostic(diagnostic: CodexDiagnostic): void {
  if (diagnostic.code === "codex_completed") return;
  console.error("Falha controlada no gateway Codex", {
    code: diagnostic.code,
    stage: diagnostic.stage,
    latencyMs: diagnostic.latencyMs,
    ...(diagnostic.protocol === undefined ? {} : { protocol: diagnostic.protocol })
  });
}

export async function startServer(
  port = 3000,
  environment: NodeJS.ProcessEnv = process.env,
  runtime: Readonly<{
    observedExecution?: ObservedApiRuntimeInput;
    realPilot?: RealPilotConfiguration;
  }> = {}
): Promise<ReturnType<typeof createApi>> {
  if (
    !runtime ||
    typeof runtime !== "object" ||
    Array.isArray(runtime) ||
    Object.keys(runtime).some((key) => !["observedExecution", "realPilot"].includes(key))
  )
    throw new Error("Configuração de execução observada inválida.");
  const canonicalOrigin = canonicalOriginFromEnvironment(environment);
  const largeUploadConfiguration = largeDocumentUploadConfiguration(environment);
  const persistentExecution = persistentExecutionConfiguration(environment);
  const realPilot = runtime.realPilot;
  if (realPilot) {
    assertRealPilotConfiguration(realPilot);
    if (
      persistentExecution?.revision !== realPilot.observed.execution.revision ||
      (runtime.observedExecution &&
        budgetDigest(runtime.observedExecution) !== budgetDigest(realPilot.input))
    )
      throw new Error("Configuração real incompatível com a execução.");
  }
  const observedExecution =
    realPilot?.observed ??
    observedApiExecutionConfiguration(environment, runtime.observedExecution);
  const hostedDocumentConfiguration = hostedDocumentPolicyConfiguration(
    environment,
    persistentExecution
  );
  const listeningOptions = {
    host: listeningHost(environment),
    port: listeningPort(port, environment)
  };
  const webDirectory = publishedWebDirectory(environment);
  const databaseUrl = environment.DATABASE_URL?.trim();
  const demoMode = environment.DEMO_MODE?.trim().toLowerCase() === "true";
  const useDevelopmentRuntime = demoMode || databaseUrl === undefined || databaseUrl.length === 0;
  const demoSeedDocuments = environment.DEMO_SEED_DOCUMENTS?.trim().toLowerCase() === "true";
  const googleOAuth = demoMode ? undefined : createGoogleOAuthFromEnvironment(environment);
  const codexGateway = createCodexAnswerGatewayFromEnvironment(environment, logCodexDiagnostic);
  const demoWebResearchGateway = createDemoWebResearchFromEnvironment(environment);
  const webResearchGateway =
    demoWebResearchGateway ?? createOpenAiWebResearchFromEnvironment(environment);
  const openAiGateway =
    codexGateway === undefined ? createOpenAiAnswerGatewayFromEnvironment(environment) : undefined;
  const configuredAnswerGateway = codexGateway ?? openAiGateway;
  const localAnswerGateway = createLocalSyntheticAnswerGateway();
  const answerGateway = configuredAnswerGateway ?? localAnswerGateway;
  const setupMessageGateway = configuredAnswerGateway;
  const codexDocumentBatchGateway = createCodexDocumentBatchGatewayFromEnvironment(
    environment,
    logCodexDiagnostic
  );
  const aiProvider =
    codexGateway !== undefined ? "codex" : openAiGateway !== undefined ? "openai" : "local";

  if ((databaseUrl === undefined || databaseUrl.length === 0) && !demoMode) {
    throw new Error(
      "DATABASE_URL é obrigatória para iniciar o site real. Use DEMO_MODE=true somente quando quiser iniciar a demonstração."
    );
  }
  if (!useDevelopmentRuntime && configuredAnswerGateway === undefined) {
    throw new Error("A OpenAI deve estar configurada para iniciar o site real.");
  }

  if (useDevelopmentRuntime) {
    const legalLibrary = createVerifiedLegalLibrary();
    const seededRetrievalFixtures = demoSeedDocuments ? developmentRetrievalFixtures : [];
    const seededDevelopmentChunks = demoSeedDocuments ? developmentChunks : [];
    const developmentMembershipRegistry = createDevelopmentIdentityRepository();
    const developmentProfile = (
      profile: Readonly<{
        condominiumId: string;
        name: string;
        cnpj: string;
        administrationCompany: string;
        unitCount: number | null;
        address: CondominiumProfile["address"];
        contact: CondominiumProfile["contact"];
      }>
    ): CondominiumProfile =>
      Object.freeze({
        ...profile,
        description: ""
      });
    const condominiumProfileRepository = createInMemoryCondominiumProfileRepository(
      [
        developmentProfile({
          condominiumId: "alameda",
          name: "Residencial Alameda",
          cnpj: "",
          administrationCompany: "",
          unitCount: null,
          address: {
            postalCode: "",
            street: "",
            number: "",
            complement: "",
            neighborhood: "",
            city: "São Paulo",
            state: "SP"
          },
          contact: { managerName: "", email: "", phone: "" }
        }),
        developmentProfile({
          condominiumId: "bosque",
          name: "Condomínio Bosque",
          cnpj: "",
          administrationCompany: "",
          unitCount: null,
          address: {
            postalCode: "",
            street: "",
            number: "",
            complement: "",
            neighborhood: "",
            city: "Campinas",
            state: "SP"
          },
          contact: { managerName: "", email: "", phone: "" }
        })
      ],
      (userId, condominiumId) => {
        const created = developmentMembershipRegistry
          .listTestCondominiums(userId)
          .find((condominium) => condominium.condominiumId === condominiumId);
        return created === undefined
          ? undefined
          : developmentProfile({ ...created, address: created.address, contact: created.contact });
      }
    );
    const developmentDocumentMemory = createDevelopmentDocumentMemory(seededRetrievalFixtures);
    const developmentDocuments: readonly RegisteredDocument[] = seededRetrievalFixtures.map(
      (chunk) => ({
        condominiumId: chunk.condominiumId,
        documentId: chunk.documentId,
        documentVersionId: chunk.documentVersionId,
        title: chunk.documentTitle,
        documentType: chunk.documentType,
        versionNumber: chunk.documentVersionNumber,
        sizeBytes: Math.max(1_024, Buffer.byteLength(chunk.content)),
        processingStatus: chunk.processingStatus,
        validityStatus: chunk.validityStatus,
        createdAt: "2026-09-01T00:00:00.000Z",
        expectedPageCount: null,
        processedPageCount: null,
        searchablePageCount: null,
        unreadablePageNumbers: [],
        extractionCompleteness: null,
        extractionMethod: null,
        ocrQualityScore: null
      })
    );
    const developmentDocumentRepository =
      createDevelopmentDocumentUploadRepository(developmentDocuments);
    const seededSourceReader = createDevelopmentDocumentSourceReader(seededDevelopmentChunks);
    const uploadSourceReader = developmentDocumentMemory.createSourceReader(
      developmentDocumentRepository
    );
    const app = createApi({
      ...(feedbackRecipient(environment)
        ? { feedbackReviewerUserId: feedbackRecipient(environment)! }
        : {}),
      ...(environment.FEEDBACK_REVIEWER_USER_IDS !== undefined
        ? { feedbackReviewerUserIds: feedbackReviewers(environment) }
        : {}),
      accessCodeAuth: await createLocalAccessCodeService(
        environment.ACCESS_CODE_DIRECTORY?.trim() || ".local/access-codes"
      ),
      secureCookies: environment.APP_ENV?.trim().toLowerCase() === "production",
      membershipRepository: developmentMembershipRegistry,
      developmentMembershipRegistry,
      condominiumProfileRepository,
      developmentDocumentMemory,
      legalCopyReader: legalLibrary,
      ...(environment.APP_ENV?.trim().toLowerCase() === "production"
        ? { demoWorkAdmission: createDemoWorkAdmission() }
        : {}),
      documentUploadRepository: developmentDocumentRepository,
      documentCatalogRepository: developmentDocumentRepository,
      aiProvider,
      ...(setupMessageGateway === undefined ? {} : { setupMessageGateway }),
      ...(codexDocumentBatchGateway === undefined ? {} : { codexDocumentBatchGateway }),
      answerUseCase: createAnswerUseCase({
        retriever: createScopedTextRetriever(
          legalLibrary.composeIndex(developmentDocumentMemory.index)
        ),
        gateway: answerGateway,
        ...(webResearchGateway === undefined ? {} : { webResearchGateway }),
        persistence: createInMemoryAnswerPersistence(),
        onValidationFailure: (diagnostic) =>
          console.error("Falha controlada na validação da resposta", diagnostic)
      }),
      retriever: createScopedTextRetriever(
        legalLibrary.composeIndex(createDevelopmentScopedRetrievalIndex(seededDevelopmentChunks))
      ),
      answerService: createAnswerService(createLocalExtractiveGateway()),
      documentSourceReader: legalLibrary.composeReader({
        async getAuthorizedPage(context, input) {
          return (
            (await uploadSourceReader.getAuthorizedPage(context, input)) ??
            (await seededSourceReader.getAuthorizedPage(context, input))
          );
        }
      })
    });
    registerCanonicalOrigin(app, canonicalOrigin);
    attachMemoryDiagnostics(app, environment);
    if (webDirectory !== undefined) registerWebAssets(app, webDirectory);
    await app.listen(listeningOptions);
    return app;
  }

  const databaseConfiguration =
    persistentExecution === undefined
      ? { connectionString: databaseUrl }
      : persistentDatabaseConfiguration(databaseUrl, environment.DATABASE_SSL_CA);
  if (
    persistentExecution !== undefined &&
    !/^[a-f0-9]{64}$/iu.test(environment.ACCESS_CODE_SECRET ?? "")
  )
    throw new Error("O runtime persistente autorizado exige autenticação por código.");
  if (
    persistentExecution !== undefined &&
    !/^[a-f0-9]{64}$/iu.test(environment.AUTH_ACCOUNT_SECRET_KEY ?? "")
  )
    throw new Error("O runtime persistente autorizado exige chave de conta válida.");
  const legacySupportRecipients = supportRecipientsFromEnvironment(environment);
  const supportRecipients = realPilot?.capabilities.supportRecipientIds ?? legacySupportRecipients;
  if (realPilot) {
    const same = (ids: readonly string[]) =>
      serializeBudgetValue([...ids].sort()) ===
      serializeBudgetValue([...realPilot.capabilities.supportRecipientIds].sort());
    if (
      (legacySupportRecipients && !same(legacySupportRecipients)) ||
      ((environment.FEEDBACK_REVIEWER_USER_IDS !== undefined ||
        environment.FEEDBACK_REVIEWER_USER_ID !== undefined) &&
        !same(feedbackReviewers(environment)))
    )
      throw new Error("Os destinatários não correspondem à revisão real.");
  }
  if (observedExecution !== undefined && supportRecipients !== undefined && realPilot === undefined)
    throw new Error("O suporte real exige composição própria aprovada.");
  if (supportRecipients !== undefined && persistentExecution === undefined)
    throw new Error("O suporte exige o manifesto sintético vigente.");
  hostedAuthoringConfiguration(environment, persistentExecution);
  const pool = new Pool(databaseConfiguration);
  const chatSessionPool = new Pool({
    ...databaseConfiguration,
    connectionString: chatSessionConnectionString(databaseConfiguration.connectionString),
    max: 10,
    connectionTimeoutMillis: 5_000
  });
  if (persistentExecution !== undefined || supportRecipients !== undefined) {
    try {
      if (persistentExecution !== undefined) await assertPersistentRuntimeReady(pool);
      if (observedExecution !== undefined)
        await assertObservedExecutionReady(pool, observedExecution);
      if (realPilot) await assertRealPilotReady({ pool, configuration: realPilot });
      if (supportRecipients !== undefined) await assertSupportChatReady(pool, supportRecipients);
    } catch (error) {
      await Promise.allSettled([chatSessionPool.end(), pool.end()]);
      throw error;
    }
  }
  let largeDocumentUploads;
  try {
    largeDocumentUploads = largeUploadConfiguration
      ? await createPublishedLargeDocumentUploads(pool, largeUploadConfiguration)
      : undefined;
  } catch (error) {
    await Promise.allSettled([chatSessionPool.end(), pool.end()]);
    throw error;
  }
  const accountActionDelivery = createAccountActionDeliveryFromEnvironment(environment);
  const identityQueryPool = createRuntimeIdentityQueryPool(pool);
  const cipher = createAccountSecretCipherFromEnvironment(environment);
  const security =
    environment.HOLDER_ACCOUNT_RETURN === "true"
      ? createActivatedHolderSecurity(
          identityQueryPool,
          createRuntimeIdentityQueryPool(pool, "app_holder_mfa"),
          cipher
        )
      : { accountSecurity: createPostgresAccountSecurity(identityQueryPool, cipher) };
  const documentStorage = createPostgresPrivateDocumentStorage(pool);
  // Nenhuma chave/flag autoriza transferência real nesta preparação (Spec 071/ADR 0043).
  const hostedDocuments = createHostedDocumentProcessingAdapters();
  const imageAnalysisAdapter = hostedDocuments.imageAnalysisAdapter;
  const imageEmbeddingAdapter = undefined;
  const embeddedDocumentWorker =
    environment.DOCUMENT_WORKER_IN_API?.trim().toLowerCase() === "true";
  const processingQueue = createPostgresProcessingJobQueue(pool);
  const documentProcessor = createScopedPostgresDocumentProcessor(
    pool,
    documentStorage,
    hostedDocuments.ocrAdapter,
    imageAnalysisAdapter,
    imageEmbeddingAdapter
  );
  let processingChain: Promise<void> = Promise.resolve();
  const processPendingDocuments = (): Promise<void> => {
    const currentRun = processingChain.then(async () => {
      await drainProcessingQueue(processingQueue, documentProcessor);
    });
    processingChain = currentRun.catch(() => {
      console.error("Falha no processamento documental em segundo plano", {
        code: "document_processing_failed"
      });
    });
    return processingChain;
  };
  const documentRepository = createPostgresDocumentUploadRepository(pool);
  const documentRetentionRepository = createPostgresDocumentRetentionRepository(pool);
  const purgeExpiredDocuments = async (): Promise<void> => {
    try {
      await documentRetentionRepository.purgeExpiredDocuments();
    } catch {
      console.error("Falha na retenção documental em segundo plano", {
        code: "document_retention_failed"
      });
    }
  };
  const authoringMemberships = createPostgresMembershipRepository(pool);
  const authoringChats = createPostgresChatRepository(pool);
  const resolveAuthoringScope: Parameters<
    typeof createHostedAuthoringModel
  >[0]["resolveScope"] = async (scope) => {
    const current = await resolveAuthorizedCondominiumContext(authoringMemberships, {
      userId: scope.userId,
      condominiumId: createCondominiumId(scope.condominiumId),
      now: new Date()
    });
    if (!(await authoringChats.find(current, scope.chatId))) throw new AccessDeniedError();
    return current;
  };
  const realAuthorization = realPilot
    ? createRealPilotAuthorization({ pool, configuration: realPilot })
    : undefined;
  const documentAuthoringModel = realPilot
    ? createRealPilotAuthoringModel({
        configuration: realPilot,
        apiKey: environment.OPENAI_API_KEY!,
        store: createPostgresObservedOperationBudgetStore(pool),
        resolveScope: resolveAuthoringScope,
        authorize: realAuthorization!.authorize,
        sourcesAreCurrent: async (input, current) => {
          if (!Array.isArray(input.data.sources)) return false;
          const reader = createPostgresDocumentSourceReader(pool);
          for (const source of input.data.sources) {
            if (source.kind === "user_report") continue;
            if (
              source.kind !== "document" ||
              typeof source.documentId !== "string" ||
              typeof source.documentVersionId !== "string" ||
              !Number.isSafeInteger(source.page)
            )
              return false;
            const page = await reader.getAuthorizedPage(current, {
              documentId: source.documentId,
              documentVersionId: source.documentVersionId,
              page: source.page
            });
            if (!page || page.content !== source.text) return false;
          }
          return true;
        }
      })
    : createHostedAuthoringModel({
        environment,
        parent: persistentExecution,
        pool,
        resolveScope: resolveAuthoringScope
      });
  const app = createApi({
    ...(documentAuthoringModel === undefined ? {} : { documentAuthoringModel }),
    ...(largeDocumentUploads === undefined ? {} : { largeDocumentUploads }),
    operationControl: realPilot
      ? createRealPilotApiOperationControl({ pool, configuration: realPilot })
      : observedExecution === undefined
        ? createPersistentApiOperationControl({
            pool,
            ...(persistentExecution === undefined ? {} : { configuration: persistentExecution })
          })
        : createObservedApiOperationControl({ pool, configuration: observedExecution }),
    ...(environment.ACCESS_CODE_SECRET === undefined
      ? {}
      : {
          accessCodeAuth: createAccessCodeService(
            createPostgresAccessCodeStore(identityQueryPool),
            environment.ACCESS_CODE_SECRET
          )
        }),
    membershipRepository: createPostgresMembershipRepository(pool),
    conversationStore: createPostgresConversationStore(pool),
    ...(supportRecipients === undefined
      ? {}
      : {
          supportChatStore: createPostgresSupportChatStore(pool),
          supportRecipientUserIds: supportRecipients,
          supportPolicy: {
            dataPolicyRevision: realPilot?.capabilities.dataPolicyRevision ?? "synthetic-only",
            allowedUserIds: persistentExecution!.policy.allowedUserIds,
            expiresAt: persistentExecution!.policy.expiresAt
          },
          ...(realAuthorization ? { supportPolicyAuthorizer: realAuthorization.current } : {})
        }),

    messageFeedbackStore: createPostgresMessageFeedbackStore(pool),
    ...(realPilot
      ? { feedbackReviewerUserIds: realPilot.capabilities.supportRecipientIds }
      : environment.FEEDBACK_REVIEWER_USER_IDS !== undefined
        ? { feedbackReviewerUserIds: feedbackReviewers(environment) }
        : {}),
    ...(feedbackRecipient(environment)
      ? { feedbackReviewerUserId: feedbackRecipient(environment)! }
      : {}),
    chatRepository: createPostgresChatRepository(pool),
    accountAuth: createPostgresAccountAuth(identityQueryPool),
    ...security,
    ...(accountActionDelivery === undefined ? {} : { accountActionDelivery }),
    ...(googleOAuth === undefined ? {} : { googleOAuth }),
    condominiumDirectory: createPostgresCondominiumDirectory(pool),
    condominiumProfileRepository: createPostgresCondominiumProfileRepository(pool),
    secureCookies: environment.APP_ENV?.trim().toLowerCase() === "production",
    authSessionRestore: environment.AUTH_SESSION_AUTO_RESTORE?.trim().toLowerCase() !== "false",
    aiProvider,
    legalCopyReader: createPostgresLegalCopyReader(pool),
    ...(setupMessageGateway === undefined ? {} : { setupMessageGateway }),
    ...(codexDocumentBatchGateway === undefined ? {} : { codexDocumentBatchGateway }),
    documentStorage,
    imageUploadsEnabled:
      realPilot !== undefined ||
      (hostedDocumentConfiguration?.policy.documents.some(
        (document) => document.mediaType !== "application/pdf"
      ) ??
        (imageAnalysisAdapter !== undefined && imageEmbeddingAdapter !== undefined)),
    documentAnalysisReader: createPostgresDocumentAnalysisReader(pool),
    documentUploadRepository: documentRepository,
    documentCatalogRepository: documentRepository,
    ...(embeddedDocumentWorker ? { processPendingDocuments } : {}),
    answerUseCase: createAnswerUseCase({
      retriever: createScopedTextRetriever(
        createPostgresScopedRetrievalIndex(pool, undefined, imageEmbeddingAdapter)
      ),
      gateway: answerGateway,
      ...(webResearchGateway === undefined ? {} : { webResearchGateway }),
      persistence: createPostgresAnswerPersistence(pool, chatSessionPool),
      onValidationFailure: (diagnostic) =>
        console.error("Falha controlada na validação da resposta", diagnostic)
    }),
    retriever: createScopedTextRetriever(
      createPostgresScopedRetrievalIndex(pool, undefined, imageEmbeddingAdapter)
    ),
    answerService: createAnswerService(createLocalExtractiveGateway()),
    answerTraceStore: createPostgresAnswerTraceStore(pool),
    documentSourceReader: createPostgresDocumentSourceReader(pool)
  });
  registerCanonicalOrigin(app, canonicalOrigin);
  attachMemoryDiagnostics(app, environment);
  if (webDirectory !== undefined) registerWebAssets(app, webDirectory);
  let documentWorkerTimer: ReturnType<typeof setInterval> | undefined;
  await purgeExpiredDocuments();
  const documentRetentionTimer = setInterval(
    () => {
      void purgeExpiredDocuments();
    },
    6 * 60 * 60 * 1_000
  );
  documentRetentionTimer.unref();
  if (embeddedDocumentWorker) {
    await processPendingDocuments();
    documentWorkerTimer = setInterval(() => {
      void processPendingDocuments();
    }, 1_000);
    documentWorkerTimer.unref();
  }
  app.addHook("onClose", async () => {
    if (documentWorkerTimer !== undefined) {
      clearInterval(documentWorkerTimer);
    }
    clearInterval(documentRetentionTimer);
    await processingChain;
    await chatSessionPool.end();
    await pool.end();
  });
  await app.listen(listeningOptions);
  return app;
}
