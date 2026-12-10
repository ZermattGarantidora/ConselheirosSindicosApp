import { createHash, randomUUID } from "node:crypto";
import { createAccessCodeService } from "../../apps/api/identity/access-code.js";
import { createPostgresAccessCodeStore } from "../../apps/api/identity/postgres-access-code-store.js";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createPostgresConversationStore } from "../../apps/api/answers/postgres-conversation-store.js";
import { createMessageFeedbackService } from "../../apps/api/answers/message-feedback.js";
import { createPostgresMessageFeedbackStore } from "../../apps/api/answers/postgres-message-feedback-store.js";
import {
  conversationHash,
  type ConversationWrite
} from "../../apps/api/answers/conversation-store.js";
import {
  backupSyntheticHistory,
  restoreSyntheticHistory
} from "../../scripts/conversation-history-backup.js";
import { createPostgresChatRepository } from "../../apps/api/chats/postgres-chat-repository.js";
import { createPostgresCondominiumDirectory } from "../../apps/api/identity/postgres-condominium-directory.js";
import { createPostgresAnswerPersistence } from "../../apps/api/answers/postgres-answer-persistence.js";
import { chatSessionConnectionString } from "../../apps/api/answers/chat-session-connection.js";
import { createAnswerUseCase } from "../../apps/api/answers/answer-use-case.js";
import { createLocalSyntheticAnswerGateway } from "../../apps/api/answers/answer-gateway.js";
import { evaluateEvidenceSufficiency } from "../../apps/api/retrieval/retrieval-ranking.js";
import { Pool, type PoolClient } from "pg";
import {
  parseLocalIntegrationUrl,
  assertLocalIntegrationTarget
} from "../../scripts/local-integration-guard.js";
import { createPostgresDocumentAnalysisReader } from "../../apps/api/analysis/document-analysis-reader.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import { createApi } from "../../apps/api/app/create-api.js";
import { createScopedDocumentProcessor } from "../../apps/api/documents/document-processing.js";
import { createPostgresPrivateDocumentStorage } from "../../apps/api/documents/postgres-private-document-storage.js";
import { createPostgresDocumentUploadRepository } from "../../apps/api/documents/postgres-document-upload-repository.js";
import { unavailableOcrAdapter } from "../../apps/api/documents/ocr-quality.js";
import { uploadDocument } from "../../apps/api/documents/upload-document.js";
import { createPostgresDocumentProcessingRepository } from "../../apps/api/documents/postgres-document-processing-repository.js";
import { createPostgresScopedRetrievalIndex } from "../../apps/api/retrieval/postgres-scoped-retrieval.js";
import { openAiImageEmbeddingProfile } from "../../apps/api/retrieval/openai-image-embedding.js";
import { geminiImageEmbeddingProfile } from "../../apps/api/retrieval/gemini-multimodal-embedding.js";
import type { EmbeddingProfile } from "../../apps/api/retrieval/retrieval-contract.js";
import { createPostgresProcessingJobQueue } from "../../apps/api/worker/postgres-processing-job-queue.js";
import { processOne } from "../../apps/api/worker/processing-worker.js";
import type { AuthorizedCondominiumContext } from "../../apps/api/identity/authorized-condominium-context.js";
import { createPostgresMembershipRepository } from "../../apps/api/identity/postgres-identity-repository.js";
import { createSyntheticPdf, createSyntheticTextPdf } from "../fixtures/synthetic-pdfs.js";
import { createLongPdfDocument, renderFullPagePdf } from "../fixtures/full-page-documents.js";
import { importOfficialLegalPdf } from "../../scripts/import-brazilian-constitution.js";
import { createPostgresLegalCopyReader } from "../../apps/api/legislation/postgres-legal-copy-reader.js";
import { createPostgresDocumentSourceReader } from "../../apps/api/documents/document-source.js";
import {
  assertSyntheticIntegrationTarget as assertSupabaseIntegrationTarget,
  createTrustedSupabaseConnectionConfig,
  parseSupabaseIntegrationUrl,
  requireSyntheticIntegrationConfirmation
} from "../../scripts/supabase-integration-guard.js";
import {
  assertSyntheticIntegrationTarget as assertNeonIntegrationTarget,
  parseNeonIntegrationUrl,
  requireSyntheticIntegrationConfirmation as requireNeonIntegrationConfirmation
} from "../../scripts/neon-integration-guard.js";

const supabaseIntegrationUrl = process.env.SUPABASE_INTEGRATION_DATABASE_URL;
const neonIntegrationUrl = process.env.NEON_INTEGRATION_DATABASE_URL;
const localIntegrationUrl = process.env.LOCAL_INTEGRATION_DATABASE_URL;

if (
  [supabaseIntegrationUrl, neonIntegrationUrl, localIntegrationUrl].filter(
    (value) => value !== undefined
  ).length > 1
) {
  throw new Error("Defina somente um destino de integração sintética por execução.");
}

const databaseUrl = localIntegrationUrl ?? supabaseIntegrationUrl ?? neonIntegrationUrl;
const assertIntegrationTarget =
  localIntegrationUrl !== undefined
    ? (client: PoolClient) => assertLocalIntegrationTarget(client, "rls")
    : supabaseIntegrationUrl === undefined
      ? assertNeonIntegrationTarget
      : assertSupabaseIntegrationTarget;

if (localIntegrationUrl !== undefined) {
  parseLocalIntegrationUrl(localIntegrationUrl, process.env.LOCAL_INTEGRATION_CONFIRMATION, "rls");
} else if (supabaseIntegrationUrl !== undefined) {
  parseSupabaseIntegrationUrl(supabaseIntegrationUrl);
  requireSyntheticIntegrationConfirmation(process.env.SUPABASE_INTEGRATION_CONFIRMATION);
} else {
  parseNeonIntegrationUrl(neonIntegrationUrl);
  requireNeonIntegrationConfirmation(process.env.NEON_INTEGRATION_CONFIRMATION);
}

const pool = new Pool(
  supabaseIntegrationUrl === undefined
    ? { connectionString: databaseUrl }
    : createTrustedSupabaseConnectionConfig(
        supabaseIntegrationUrl,
        process.env.SUPABASE_INTEGRATION_CA_CERT
      )
);
const alamedaId = randomUUID();
const bosqueId = randomUUID();
const userId = randomUUID();

async function resetFixtures(client: PoolClient): Promise<void> {
  // A biblioteca pública também pertence às fixtures deste banco sintético dedicado.
  // Fontes de uma execução anterior não podem contaminar os cenários seguintes.
  await client.query(
    "TRUNCATE app.audit_events, app.model_invocation_evidence, app.model_invocations, app.feedback, app.citations, app.answer_claims, app.answers, app.retrieval_evidence, app.retrieval_runs, app.questions, app.document_chunk_embeddings, app.document_chunks, app.document_pages, app.processing_jobs, app.document_version_states, app.document_versions, app.documents, app.document_original_contents, app.storage_objects, app.memberships, app.condominiums, app.users, app.legal_source_chunks, app.legal_source_pages, app.legal_source_versions, app.legal_sources CASCADE"
  );
  await client.query("INSERT INTO app.users (id, auth_subject, status) VALUES ($1, $2, 'active')", [
    userId,
    "sindico-sintetico"
  ]);
  await client.query(
    "INSERT INTO app.condominiums (id, display_name, status) VALUES ($1, 'Alameda', 'active'), ($2, 'Bosque', 'active')",
    [alamedaId, bosqueId]
  );
  await client.query(
    "INSERT INTO app.memberships (condominium_id, id, user_id, role_key, status, valid_from, revision) VALUES ($1, $2, $3, 'manager', 'active', now() - interval '1 day', 'v1')",
    [alamedaId, randomUUID(), userId]
  );
}

async function asRuntime<T>(
  condominiumId: string | undefined,
  operation: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE app_runtime");
    await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    if (condominiumId !== undefined) {
      await client.query("SELECT set_config('app.condominium_id', $1, true)", [condominiumId]);
    }
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error: unknown) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function processQueuedJob(
  queue: ReturnType<typeof createPostgresProcessingJobQueue>,
  processor: ReturnType<typeof createScopedDocumentProcessor>
): Promise<"processed" | "idle"> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const result = await processOne(queue, processor);
    if (result === "processed" || attempt === 2) return result;
    await new Promise<void>((resolve) => setTimeout(resolve, 250));
  }
  return "idle";
}

describe("RLS de isolamento por condomínio", () => {
  it("AC-8203–8212: seis destinatários recebem um relato durável sem acesso ao acervo", async () => {
    const reviewer = randomUUID(),
      outsider = randomUUID(),
      chatId = randomUUID();
    await pool.query(
      "INSERT INTO app.users (id,auth_subject,status) VALUES ($1,$2,'active'),($3,$4,'active')",
      [reviewer, `FICTÍCIO-reviewer-${reviewer}`, outsider, `FICTÍCIO-outsider-${outsider}`]
    );
    const context: AuthorizedCondominiumContext = {
      condominiumId: createCondominiumId(alamedaId),
      userId: userId as AuthorizedCondominiumContext["userId"],
      roleKey: "manager",
      membershipRevision: "v1",
      permissions: ["document:read", "document:upload"]
    };
    await createPostgresChatRepository(pool).create(context, {
      id: chatId,
      title: "FICTÍCIO. Relatos"
    });
    const journal = createPostgresConversationStore(pool),
      store = createPostgresMessageFeedbackStore(pool);
    const scope = {
        kind: "chat" as const,
        userId: context.userId,
        condominiumId: alamedaId,
        chatId
      },
      id = randomUUID(),
      messageId = randomUUID();
    await journal.append(scope, {
      id,
      requestKey: randomUUID(),
      inputHash: conversationHash(id),
      createdAt: new Date().toISOString(),
      messages: [
        {
          id: messageId,
          role: "assistant",
          kind: "setup",
          text: "FICTÍCIO. Mensagem que não será copiada para a caixa."
        }
      ],
      response: {},
      metadata: { source: "server" }
    });
    const reviewers = [reviewer, ...Array.from({ length: 5 }, () => randomUUID())];
    for (const id of reviewers.slice(1)) {
      await pool.query("INSERT INTO app.users (id,auth_subject,status) VALUES ($1,$2,'active')", [
        id,
        `FICTÍCIO-reviewer-${id}`
      ]);
    }
    const service = createMessageFeedbackService({ journal, store, recipientIds: reviewers });
    const input = {
      entryId: id,
      messageId,
      requestId: randomUUID(),
      classification: "incorrect" as const,
      comment: "FICTÍCIO. Conferir o próximo passo."
    };
    const saved = await service.submit(scope, input);
    expect(await service.submit(scope, input)).toEqual(saved);
    expect(
      await createMessageFeedbackService({
        journal: createPostgresConversationStore(pool),
        store: createPostgresMessageFeedbackStore(pool),
        recipientIds: reviewers
      }).latest(scope, id, messageId)
    ).toEqual(saved);
    for (const id of reviewers) {
      expect((await service.inbox(id)).reports).toEqual([saved]);
    }
    const changed = createMessageFeedbackService({ journal, store, recipientIds: [outsider] });
    expect(await changed.submit(scope, input)).toEqual(saved);
    expect((await changed.inbox(outsider)).reports).toEqual([]);
    const recipientCount = await pool.query(
      "SELECT count(*)::int AS count FROM app.message_feedback_recipients WHERE feedback_id=$1",
      [saved.feedbackId]
    );
    expect(recipientCount.rows[0].count).toBe(6);
    const failing = createMessageFeedbackService({
      journal,
      store,
      recipientIds: [reviewer, "ffffffff-ffff-4fff-8fff-ffffffffffff"]
    });
    const failedRequest = randomUUID();
    const failedAttempt = failing.submit(scope, { ...input, requestId: failedRequest });
    await expect(failedAttempt).rejects.toMatchObject({ statusCode: 503 });
    const failedRows = await pool.query("SELECT id FROM app.message_feedback WHERE request_id=$1", [
      failedRequest
    ]);
    expect(failedRows.rowCount).toBe(0);
    expect(await store.inbox(outsider)).toEqual([]);
    for (const classification of ["incorrect", "incomplete", "correct"] as const) {
      if (classification !== "incorrect") {
        const rating = {
          ...input,
          requestId: randomUUID(),
          classification,
          comment: classification === "correct" ? null : "FICTÍCIO. Incompleto."
        };
        expect(await service.submit(scope, rating)).toEqual(await service.submit(scope, rating));
      }
      for (const id of reviewers)
        expect((await service.inbox(id)).summary).toEqual({
          correct: Number(classification === "correct"),
          incomplete: Number(classification === "incomplete"),
          incorrect: Number(classification === "incorrect")
        });
      expect((await changed.inbox(outsider)).summary).toEqual({
        correct: 0,
        incomplete: 0,
        incorrect: 0
      });
    }
    await expect(
      service.latest({ ...scope, condominiumId: bosqueId }, id, messageId)
    ).rejects.toThrow();
    await expect(
      service.latest({ ...scope, chatId: randomUUID() }, id, messageId)
    ).rejects.toThrow();
    await expect(
      service.submit(scope, { ...input, comment: "FICTÍCIO. Outro comentário." })
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      asRuntime(alamedaId, (client) =>
        client.query("UPDATE app.message_feedback SET comment='FICTÍCIO' WHERE id=$1", [
          saved.feedbackId
        ])
      )
    ).rejects.toMatchObject({ code: "42501" });
    for (const reader of [...reviewers, outsider]) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL ROLE app_runtime");
        await client.query(
          "SELECT set_config('app.user_id',$1,true),set_config('app.condominium_id',$2,true)",
          [reader, alamedaId]
        );
        const expected = reader === outsider ? 0 : 2;
        expect((await client.query("SELECT * FROM app.message_feedback")).rowCount).toBe(expected);
        const recipientRows = await client.query("SELECT * FROM app.message_feedback_recipients");
        expect(recipientRows.rowCount).toBe(expected);
        expect((await client.query("SELECT * FROM app.conversation_entries")).rowCount).toBe(0);
        expect((await client.query("SELECT * FROM app.documents")).rowCount).toBe(0);
        await client.query("COMMIT");
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    }
    await pool.query(
      "UPDATE app.memberships SET status='revoked',revoked_at=now() WHERE user_id=$1 AND condominium_id=$2",
      [userId, alamedaId]
    );
    await expect(service.submit(scope, { ...input, requestId: randomUUID() })).rejects.toThrow();
    expect((await service.inbox(reviewer)).reports).toHaveLength(2);
    const primary = [...reviewers].sort()[0]!;
    await pool.query("DELETE FROM app.users WHERE id=$1", [primary]);
    expect(await store.inbox(primary)).toEqual([]);
    for (const id of reviewers.filter((id) => id !== primary)) {
      const inbox = await service.inbox(id);
      expect(inbox.reports).toHaveLength(2);
      expect(inbox.reports).toContainEqual(saved);
      expect(inbox.summary).toEqual({ correct: 1, incomplete: 0, incorrect: 0 });
    }
    await pool.query("DELETE FROM app.conversation_entries WHERE id=$1", [id]);
    for (const id of reviewers) {
      expect((await service.inbox(id)).reports).toHaveLength(0);
    }
    const remainingRecipients = await pool.query(
      "SELECT count(*)::int AS count FROM app.message_feedback_recipients WHERE feedback_id=$1",
      [saved.feedbackId]
    );
    expect(remainingRecipients.rows[0].count).toBe(0);
  });
  it("AC-6808: códigos e aparelhos persistem, respeitam bloqueio/MFA e não concedem provisionamento ao runtime", async () => {
    const secret = "d".repeat(64); // Segredo exclusivamente sintético.
    const operator = createAccessCodeService(createPostgresAccessCodeStore(pool), secret);
    const code = await operator.provision(userId);
    const runtime = <T>(
      operation: (service: ReturnType<typeof createAccessCodeService>) => Promise<T>
    ) =>
      asRuntime(undefined, (client) =>
        operation(createAccessCodeService(createPostgresAccessCodeStore(client), secret))
      );
    const session = (await runtime((service) => service.login(code)))!;
    expect(session.userId).toBe(userId);
    expect(await runtime((service) => service.authenticate(session.token))).toMatchObject({
      userId
    });
    await expect(runtime((service) => service.provision(userId))).rejects.toMatchObject({
      code: "42501"
    });
    await expect(
      asRuntime(undefined, (client) => client.query("SELECT * FROM app.access_codes"))
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asRuntime(undefined, (client) => client.query("SELECT * FROM app.device_sessions"))
    ).rejects.toMatchObject({ code: "42501" });
    await pool.query("UPDATE app.users SET status='blocked' WHERE id=$1", [userId]);
    expect(await runtime((service) => service.authenticate(session.token))).toBeUndefined();
    expect(await runtime((service) => service.login(code))).toBeUndefined();
    await pool.query("UPDATE app.users SET status='active',mfa_enabled_at=now() WHERE id=$1", [
      userId
    ]);
    expect(await runtime((service) => service.login(code))).toBeUndefined();
    await expect(operator.provision(userId)).rejects.toThrow();
    await pool.query("UPDATE app.users SET mfa_enabled_at=NULL WHERE id=$1", [userId]);
    const changed = await operator.provision(userId);
    expect(await runtime((service) => service.login(code))).toBeUndefined();
    expect(await runtime((service) => service.authenticate(session.token))).toBeUndefined();
    const newSession = (await runtime((service) => service.login(changed)))!;
    await runtime((service) => service.logout(newSession.token));
    expect(await runtime((service) => service.authenticate(newSession.token))).toBeUndefined();
  });
  it("AC-5810: backfill da atualização conserva mensagens legadas sem geração retroativa", async () => {
    const context: AuthorizedCondominiumContext = {
      condominiumId: createCondominiumId(alamedaId),
      userId: userId as AuthorizedCondominiumContext["userId"],
      roleKey: "manager",
      membershipRevision: "v1",
      permissions: ["document:read", "document:upload"]
    };
    const persistence = createPostgresAnswerPersistence(pool);
    const answer = await createAnswerUseCase({
      persistence,
      gateway: createLocalSyntheticAnswerGateway(),
      retriever: {
        search: async () => ({
          pipelineVersion: "hybrid-v1",
          queryHash: "a".repeat(64),
          candidateCount: 0,
          selectedCount: 0,
          evidence: [],
          sufficiency: evaluateEvidenceSufficiency([])
        })
      }
    }).ask(context, { question: "Olá", requestId: randomUUID() });
    const migration = await readFile(
      "infrastructure/database/034_conversation_history.sql",
      "utf8"
    );
    const start = migration.indexOf("-- Backfill executado");
    const end = migration.lastIndexOf("COMMIT;");
    if (start < 0 || end < start) throw new Error("Backfill da migração não encontrado.");
    await pool.query(migration.slice(start, end));
    const page = await createPostgresConversationStore(pool).list({
      kind: "chat",
      userId: context.userId,
      condominiumId: alamedaId,
      chatId: "00000000-0000-4000-8000-000000000000"
    });
    expect(page.entries).toHaveLength(1);
    expect(page.entries[0]!.messages.map((message) => message.text)).toEqual([
      "Olá",
      answer.answer
    ]);
    expect(page.entries[0]!.messages[1]!.id).toBe(answer.answerId);
    expect(page.entries[0]!.metadata).toMatchObject({
      origin: "legacy_backfill",
      memoryReplaySafe: false
    });
  });
  it("AC-5809: cadastro e recibo são atômicos e retentativas concorrentes não duplicam condomínio", async () => {
    const directory = createPostgresCondominiumDirectory(pool);
    const owner = "sindico-sintetico" as AuthorizedCondominiumContext["userId"];
    const input = { name: "Cadastro FICTÍCIO recuperável", unitCount: 17 };
    const operation = { requestKey: randomUUID(), inputHash: conversationHash(input) };
    const [first, repeated] = await Promise.all([
      directory.createForUser(owner, input, operation),
      directory.createForUser(owner, input, operation)
    ]);
    expect(repeated).toEqual(first);
    expect(
      (await directory.listAuthorized(owner)).filter(
        (item) => item.condominiumId === first.condominiumId
      )
    ).toHaveLength(1);
    await expect(
      directory.createForUser(
        owner,
        { ...input, unitCount: 19 },
        { ...operation, inputHash: conversationHash({ ...input, unitCount: 19 }) }
      )
    ).rejects.toMatchObject({ statusCode: 409 });
    await pool.query(
      "UPDATE app.memberships SET status='revoked',revoked_at=now() WHERE condominium_id=$1",
      [first.condominiumId]
    );
    await expect(directory.createForUser(owner, input, operation)).rejects.toMatchObject({
      statusCode: 403
    });
  }, 30_000);
  it("AC-5801/5803/5809: journal conserva ambos os lados após processo novo e backup/restauração isolada", async () => {
    const context: AuthorizedCondominiumContext = {
      condominiumId: createCondominiumId(alamedaId),
      userId: userId as AuthorizedCondominiumContext["userId"],
      roleKey: "manager",
      membershipRevision: "v1",
      permissions: ["document:read", "document:upload"]
    };
    const chatId = randomUUID();
    await createPostgresChatRepository(pool).create(context, {
      id: chatId,
      title: "Histórico FICTÍCIO"
    });
    const store = createPostgresConversationStore(pool);
    const session = await store.beginSetup(context.userId);
    const setupScope = { kind: "setup" as const, userId: context.userId, setupSessionId: session };
    const scope = {
      kind: "chat" as const,
      userId: context.userId,
      condominiumId: alamedaId,
      chatId
    };
    const write = (
      kind: "setup" | "document_status" | "question_answer",
      key: string
    ): ConversationWrite => ({
      id: randomUUID(),
      requestKey: key,
      inputHash: conversationHash(key),
      createdAt: "2026-10-30T12:00:00.000Z",
      messages: [
        { id: randomUUID(), role: "user", kind, text: `FICTÍCIO pergunta ${key}` },
        { id: randomUUID(), role: "assistant", kind, text: `FICTÍCIO resposta original ${key}` }
      ],
      response: { message: `FICTÍCIO resposta original ${key}` },
      metadata: { source: "server", kind }
    });
    await store.append(setupScope, write("setup", "cadastro"));
    await store.bindSetup(context.userId, session, scope);
    await store.append(scope, write("document_status", "documento"));
    const last = write("question_answer", "pergunta");
    await store.append(scope, last);
    expect((await store.append(scope, { ...last, id: randomUUID() })).id).toBe(last.id);
    await expect(store.append(scope, { ...last, inputHash: "a".repeat(64) })).rejects.toMatchObject(
      { statusCode: 409 }
    );
    const before = await store.list(scope);
    const recent = await store.list(scope, 1);
    expect(
      (await store.list(scope, 2, recent.nextCursor!)).entries.map((entry) => entry.id)
    ).toEqual(before.entries.slice(0, 2).map((entry) => entry.id));
    await expect(store.list({ ...scope, condominiumId: bosqueId })).rejects.toMatchObject({
      statusCode: 404
    });
    await expect(
      store.list({ ...scope, userId: randomUUID() as typeof context.userId })
    ).rejects.toMatchObject({ statusCode: 404 });
    if (neonIntegrationUrl || localIntegrationUrl) {
      const restarted = await promisify(execFile)(
        process.execPath,
        [
          "scripts/run-tsx.mjs",
          "tests/fixtures/conversation-history-restart.ts",
          userId,
          alamedaId,
          chatId
        ],
        { timeout: 30_000, maxBuffer: 1_000_000, windowsHide: true }
      );
      expect(JSON.parse(restarted.stdout)).toEqual(before);
    }
    const backup = JSON.parse(
      JSON.stringify(
        await backupSyntheticHistory(
          pool,
          localIntegrationUrl ? "local" : supabaseIntegrationUrl ? "supabase" : "neon"
        )
      )
    );
    const schema = `history_restore_${randomUUID().replaceAll("-", "")}`;
    try {
      await expect(
        restoreSyntheticHistory(pool, { ...backup, sha256: "0".repeat(64) }, schema)
      ).rejects.toThrow("inválido");
      await expect(restoreSyntheticHistory(pool, backup, "app")).rejects.toThrow("inválido");
      await restoreSyntheticHistory(
        pool,
        backup,
        schema,
        localIntegrationUrl ? "local" : supabaseIntegrationUrl ? "supabase" : "neon"
      );
      const restored = createPostgresConversationStore(pool, schema);
      expect(await restored.list(scope)).toEqual(before);
      await expect(restored.list({ ...scope, condominiumId: bosqueId })).rejects.toMatchObject({
        statusCode: 404
      });
      const next = await restored.append(scope, write("document_status", "depois"));
      expect(next.sequence).toBeGreaterThan(before.entries.at(-1)!.sequence);
      expect((await store.list(scope)).entries).toHaveLength(3);
      const nextSession = await store.beginSetup(context.userId);
      const nextScope = {
        kind: "setup" as const,
        userId: context.userId,
        setupSessionId: nextSession
      };
      const firstWrites = Array.from({ length: 3 }, (_, index) =>
        store.append(nextScope, write("setup", `antes-${index}`))
      );
      const binding = store.bindSetup(context.userId, nextSession, scope);
      const lateWrites = Array.from({ length: 9 }, (_, index) =>
        store.append(nextScope, write("setup", `concorrente-${index}`))
      );
      const outcomes = await Promise.allSettled([...firstWrites, ...lateWrites]);
      await binding;
      const confirmed = outcomes.filter((outcome) => outcome.status === "fulfilled");
      for (const outcome of outcomes)
        if (outcome.status === "rejected")
          expect(outcome.reason).toMatchObject({ statusCode: 404 });
      expect((await store.list(scope)).entries).toHaveLength(3 + confirmed.length);
    } finally {
      if (/^history_restore_[a-f0-9]{32}$/.test(schema))
        await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    }
  }, 60_000);
  beforeAll(async () => {
    const client = await pool.connect();

    try {
      await assertIntegrationTarget(client);
    } finally {
      client.release();
    }
  });

  beforeEach(async () => {
    const client = await pool.connect();

    try {
      await resetFixtures(client);
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    await pool.end();
  });

  it("AC-4301/4305/4306: memória recente persiste e lock impede concorrência entre clientes", async () => {
    const sessionPool = new Pool({
      connectionString: chatSessionConnectionString(databaseUrl!),
      max: 3,
      connectionTimeoutMillis: 5_000
    });
    try {
      const context: AuthorizedCondominiumContext = {
        condominiumId: createCondominiumId(alamedaId),
        userId: userId as AuthorizedCondominiumContext["userId"],
        roleKey: "manager",
        membershipRevision: "v1",
        permissions: ["document:read", "document:upload"]
      };
      const chats = createPostgresChatRepository(pool);
      const chatId = randomUUID();
      await chats.create(context, { id: chatId, title: "Memória sintética" });
      const persistence = createPostgresAnswerPersistence(pool, sessionPool);
      const useCase = createAnswerUseCase({
        persistence,
        gateway: createLocalSyntheticAnswerGateway(),
        retriever: {
          search: async () => ({
            pipelineVersion: "hybrid-v1",
            queryHash: "a".repeat(64),
            candidateCount: 0,
            selectedCount: 0,
            evidence: [],
            sufficiency: evaluateEvidenceSufficiency([])
          })
        }
      });
      await useCase.ask(context, {
        chatId,
        question: "Olá",
        requestId: randomUUID(),
        revalidateConversation: async () => {
          expect(await chats.find(context, chatId)).toBeDefined();
        }
      });
      const restored = createPostgresAnswerPersistence(pool, sessionPool);
      const history = await restored.listConversationHistory(context, 8, { chatId });
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({ chatId, question: "Olá", memoryReplaySafe: true });
      expect(await restored.listConversationHistory(context, 8, { chatId: randomUUID() })).toEqual(
        []
      );
      const release = await persistence.acquireChatTurn!(context, chatId);
      try {
        const concurrentRelease = await restored.acquireChatTurn!(context, chatId);
        if (concurrentRelease !== undefined) await concurrentRelease();
        expect(concurrentRelease).toBeUndefined();
      } finally {
        await release!();
      }
      const reacquired = await restored.acquireChatTurn!(context, chatId);
      expect(reacquired).toBeTypeOf("function");
      await reacquired!();
    } finally {
      await sessionPool.end();
    }
  });

  it("AC-3903/3904/3906: legislação sintética respeita conferência, cópia histórica e revogação sob RLS", async () => {
    const sourceId = randomUUID();
    const versionId = randomUUID();
    const pdf = createSyntheticPdf(["Regra LEGALVERIFICADASINTETICA com conferencia temporal."], {
      pageWidth: 900
    });
    const client = await pool.connect();
    try {
      await importOfficialLegalPdf(
        client,
        {
          id: sourceId,
          versionId,
          title: "Norma exclusivamente sintética",
          issuingAuthority: "Emissor sintético",
          officialUrl: "https://www.planalto.gov.br/controle-sintetico",
          versionLabel: "Fixture sintética",
          effectiveThrough: "Conferência de teste",
          verifiedAt: "2026-10-22",
          reviewDueAt: "2026-11-21"
        },
        pdf
      );
    } finally {
      client.release();
    }
    const context: AuthorizedCondominiumContext = {
      condominiumId: createCondominiumId(alamedaId),
      userId: userId as AuthorizedCondominiumContext["userId"],
      roleKey: "manager",
      membershipRevision: "v1",
      permissions: ["document:read"]
    };
    const search = {
      query: "LEGALVERIFICADASINTETICA",
      limit: 8,
      minimumQualityScore: 0.7,
      asOf: new Date("2026-10-22T12:00:00Z")
    };
    const index = createPostgresScopedRetrievalIndex(pool);
    const copyReader = createPostgresLegalCopyReader(pool);
    const input = { documentId: sourceId, documentVersionId: versionId };
    try {
      expect(
        (await index.findAuthorizedCandidates(context, search)).some(
          (item) => item.documentId === sourceId
        )
      ).toBe(true);
      for (const date of ["2026-10-21", "2026-11-21"]) {
        expect(
          (await index.findAuthorizedCandidates(context, { ...search, asOf: new Date(date) })).some(
            (item) => item.documentId === sourceId
          )
        ).toBe(false);
      }
      expect(await copyReader.getAuthorizedCopy(context, input)).toEqual(pdf);
      await pool.query("UPDATE app.legal_source_versions SET is_current = false WHERE id = $1", [
        versionId
      ]);
      expect(
        await createPostgresDocumentSourceReader(pool).getAuthorizedPage(context, {
          ...input,
          page: 1
        })
      ).toMatchObject({ content: expect.stringContaining("LEGALVERIFICADASINTETICA") });
      expect(
        await copyReader.getAuthorizedCopy(
          { ...context, condominiumId: createCondominiumId(bosqueId) },
          input
        )
      ).toBeUndefined();
      await pool.query(
        "UPDATE app.memberships SET status = 'revoked', revoked_at = now() WHERE user_id = $1",
        [userId]
      );
      expect(await copyReader.getAuthorizedCopy(context, input)).toBeUndefined();
    } finally {
      await pool.query("DELETE FROM app.legal_source_chunks WHERE legal_source_version_id = $1", [
        versionId
      ]);
      await pool.query("DELETE FROM app.legal_source_pages WHERE legal_source_version_id = $1", [
        versionId
      ]);
      await pool.query("DELETE FROM app.legal_source_versions WHERE id = $1", [versionId]);
      await pool.query("DELETE FROM app.legal_sources WHERE id = $1", [sourceId]);
    }
  });

  it("AC-3906: reiniciar as fixtures remove também evidência legal do cenário anterior", async () => {
    const sourceId = randomUUID();
    const context: AuthorizedCondominiumContext = {
      condominiumId: createCondominiumId(alamedaId),
      userId: userId as AuthorizedCondominiumContext["userId"],
      roleKey: "manager",
      membershipRevision: "v1",
      permissions: ["document:read"]
    };
    const search = {
      query: "LIMPEZALEGALINTEGRACAOSINTETICA",
      limit: 8,
      minimumQualityScore: 0.7,
      asOf: new Date("2026-10-22T12:00:00Z")
    };
    const index = createPostgresScopedRetrievalIndex(pool);
    const client = await pool.connect();
    try {
      await importOfficialLegalPdf(
        client,
        {
          id: sourceId,
          title: "Norma sintética para isolamento das fixtures",
          issuingAuthority: "Emissor sintético",
          officialUrl: "https://www.planalto.gov.br/controle-sintetico-limpeza",
          versionLabel: "Fixture sintética de limpeza",
          effectiveThrough: "Conferência de teste",
          verifiedAt: "2026-10-22",
          reviewDueAt: "2026-11-21"
        },
        createSyntheticPdf(["Regra LIMPEZALEGALINTEGRACAOSINTETICA da biblioteca de teste."], {
          pageWidth: 900
        })
      );
      expect(
        (await index.findAuthorizedCandidates(context, search)).some(
          (candidate) => candidate.documentId === sourceId
        )
      ).toBe(true);

      await resetFixtures(client);

      // A mesma identidade volta a estar autorizada, mas a fonte do cenário anterior não existe.
      expect(await index.findAuthorizedCandidates(context, search)).toEqual([]);
    } finally {
      client.release();
    }
  });

  it("permite somente o condomínio selecionado", async () => {
    await pool.query(
      "INSERT INTO app.memberships (condominium_id, id, user_id, role_key, status, valid_from, revision) VALUES ($1, $2, $3, 'manager', 'active', now() - interval '1 day', 'v1')",
      [bosqueId, randomUUID(), userId]
    );

    const result = await asRuntime(alamedaId, (client) =>
      client.query<{ id: string }>("SELECT id FROM app.condominiums ORDER BY display_name")
    );

    expect(result.rows).toEqual([{ id: alamedaId }]);
  });

  it("não confirma a existência de condomínio sem associação", async () => {
    const result = await asRuntime(alamedaId, (client) =>
      client.query<{ id: string }>("SELECT id FROM app.condominiums WHERE id = $1", [bosqueId])
    );

    expect(result.rows).toEqual([]);
  });

  it("falha fechado quando o condomínio selecionado não está no contexto", async () => {
    const result = await asRuntime(undefined, (client) =>
      client.query<{ id: string }>("SELECT id FROM app.condominiums")
    );

    expect(result.rows).toEqual([]);
  });

  it("nega acesso após revogação", async () => {
    await pool.query(
      "UPDATE app.memberships SET status = 'revoked', revoked_at = now() WHERE user_id = $1",
      [userId]
    );

    const result = await asRuntime(alamedaId, (client) =>
      client.query<{ id: string }>("SELECT id FROM app.condominiums")
    );

    expect(result.rows).toEqual([]);
  });

  it("AC-3803: chats persistem e a RLS isola também membros do mesmo condomínio", async () => {
    const context: AuthorizedCondominiumContext = {
      condominiumId: createCondominiumId(alamedaId),
      userId: userId as AuthorizedCondominiumContext["userId"],
      roleKey: "manager",
      membershipRevision: "v1",
      permissions: ["document:read"]
    };
    const otherUserId = randomUUID();
    await pool.query("INSERT INTO app.users(id, auth_subject, status) VALUES ($1, $2, 'active')", [
      otherUserId,
      `synthetic-${otherUserId}`
    ]);
    await pool.query(
      "INSERT INTO app.memberships(condominium_id, id, user_id, role_key, status, valid_from, revision) VALUES ($1, $2, $3, 'manager', 'active', now() - interval '1 day', 'v1')",
      [alamedaId, randomUUID(), otherUserId]
    );
    const chatId = randomUUID();
    const repository = createPostgresChatRepository(pool);
    await repository.create(context, { id: chatId, title: "Histórico sintético" });
    const restored = createPostgresChatRepository(pool);
    expect((await restored.list(context))[0]).toMatchObject({
      id: chatId,
      title: "Histórico sintético"
    });
    const other = { ...context, userId: otherUserId as AuthorizedCondominiumContext["userId"] };
    expect(await restored.list(other)).toEqual([]);
    expect(await restored.find(other, chatId)).toBeUndefined();
    expect(await restored.rename(other, chatId, "Invadir")).toBe(false);
    expect(await restored.hide(other, chatId)).toBe(false);
    const raw = await asRuntime(alamedaId, async (client) => {
      await client.query("SELECT set_config('app.user_id', $1, true)", [otherUserId]);
      return client.query("SELECT title FROM app.chats WHERE id = $1", [chatId]);
    });
    expect(raw.rows).toEqual([]);
    expect(await restored.rename(context, chatId, "Renomeado")).toBe(true);
    expect(await restored.hide(context, chatId)).toBe(true);
    expect(await restored.list(context)).toEqual([]);
  });

  it("AC-3704: persiste a pendência, bloqueia busca/análise e confirma com autor sob RLS", async () => {
    const context: AuthorizedCondominiumContext = {
      condominiumId: createCondominiumId(alamedaId),
      userId: userId as AuthorizedCondominiumContext["userId"],
      roleKey: "manager",
      membershipRevision: "v1",
      permissions: ["document:read", "document:upload"]
    };
    const repository = createPostgresDocumentUploadRepository(pool);
    const storage = createPostgresPrivateDocumentStorage(pool);
    const uploaded = await uploadDocument(storage, repository, context, {
      title: "Ata.pdf",
      documentType: "other",
      selectedCondominiumName: "Alameda",
      validityConfirmed: true,
      content: createSyntheticPdf(["Condominio Bosque", "Piscina fecha as 21 horas."], {
        pageWidth: 900
      })
    });
    expect(
      await processQueuedJob(
        createPostgresProcessingJobQueue(pool),
        createScopedDocumentProcessor(createPostgresDocumentProcessingRepository(pool, storage))
      )
    ).toBe("processed");
    const reloaded = createPostgresDocumentUploadRepository(pool);
    expect((await reloaded.listAuthorized(context))[0]).toMatchObject({
      processingStatus: "needs_review",
      condominiumCheck: {
        status: "pending",
        expectedName: "Alameda",
        detectedNames: ["Condominio Bosque"]
      }
    });
    const index = createPostgresScopedRetrievalIndex(pool);
    const search = { query: "piscina", limit: 8, minimumQualityScore: 0.7, asOf: new Date() };
    const analysis = createPostgresDocumentAnalysisReader(pool);
    expect(await index.findAuthorizedCandidates(context, search)).toEqual([]);
    expect(await analysis.readAuthorized(context, [uploaded.documentVersionId])).toEqual([]);
    expect(
      await reloaded.confirmCondominium?.(
        { ...context, permissions: ["document:read"] },
        uploaded.documentVersionId
      )
    ).toBe(false);
    expect(
      await reloaded.confirmCondominium?.(
        { ...context, condominiumId: createCondominiumId(bosqueId) },
        uploaded.documentVersionId
      )
    ).toBe(false);
    expect(await reloaded.confirmCondominium?.(context, uploaded.documentVersionId)).toBe(true);
    expect(
      (await index.findAuthorizedCandidates(context, search)).some(
        (candidate) => candidate.documentVersionId === uploaded.documentVersionId
      )
    ).toBe(true);
    expect(await analysis.readAuthorized(context, [uploaded.documentVersionId])).toHaveLength(1);
    const decision = await pool.query<{
      condominium_check: { status: string; confirmedByUserId: string; confirmedAt: string };
    }>(
      "SELECT condominium_check FROM app.document_version_states WHERE condominium_id = $1 AND document_version_id = $2",
      [alamedaId, uploaded.documentVersionId]
    );
    expect(decision.rows[0]?.condominium_check).toMatchObject({
      status: "confirmed",
      confirmedByUserId: userId,
      confirmedAt: expect.any(String)
    });
    expect(await reloaded.confirmCondominium?.(context, uploaded.documentVersionId)).toBe(false);
  });

  it("persiste o upload, reivindica o job e publica páginas e chunks no tenant correto", async () => {
    const content = createSyntheticTextPdf();
    const context: AuthorizedCondominiumContext = {
      condominiumId: createCondominiumId(alamedaId),
      userId: userId as AuthorizedCondominiumContext["userId"],
      roleKey: "manager",
      membershipRevision: "v1",
      permissions: ["document:read", "document:upload"]
    };
    const storage = createPostgresPrivateDocumentStorage(pool);

    const uploaded = await uploadDocument(
      storage,
      createPostgresDocumentUploadRepository(pool),
      context,
      { title: "Convenção Alameda sintética", documentType: "convention", content }
    );

    const storedOriginal = await pool.query<{ size_bytes: string }>(
      `
        SELECT octet_length(content)::text AS size_bytes
        FROM app.document_original_contents
        WHERE condominium_id = $1 AND storage_object_id = $2
      `,
      [alamedaId, uploaded.storageObjectId]
    );
    expect(storedOriginal.rows).toEqual([{ size_bytes: String(content.length) }]);

    const queued = await pool.query<{
      status: string;
      processing_status: string;
      current_processing_job_id: string;
    }>(
      `
          SELECT pj.status, dvs.processing_status, dvs.current_processing_job_id
          FROM app.processing_jobs AS pj
          JOIN app.document_version_states AS dvs
            ON dvs.condominium_id = pj.condominium_id
            AND dvs.document_version_id = pj.document_version_id
          WHERE pj.condominium_id = $1 AND pj.document_version_id = $2
        `,
      [alamedaId, uploaded.documentVersionId]
    );

    expect(queued.rows).toMatchObject([
      {
        status: "queued",
        processing_status: "uploaded",
        current_processing_job_id: expect.any(String)
      }
    ]);

    const processorRepository = createPostgresDocumentProcessingRepository(pool, storage);
    const result = await processQueuedJob(
      createPostgresProcessingJobQueue(pool),
      createScopedDocumentProcessor(processorRepository, unavailableOcrAdapter)
    );

    expect(result).toBe("processed");
    const processed = await pool.query<{
      job_status: string;
      processing_status: string;
      page_count: string;
      chunk_count: string;
      extracted_text: string;
    }>(
      `
          SELECT
            pj.status AS job_status,
            dvs.processing_status,
            (SELECT count(*)::text FROM app.document_pages WHERE condominium_id = pj.condominium_id AND document_version_id = pj.document_version_id) AS page_count,
            (SELECT count(*)::text FROM app.document_chunks WHERE condominium_id = pj.condominium_id AND document_version_id = pj.document_version_id) AS chunk_count,
            (SELECT extracted_text FROM app.document_pages WHERE condominium_id = pj.condominium_id AND document_version_id = pj.document_version_id ORDER BY page_index LIMIT 1) AS extracted_text
          FROM app.processing_jobs AS pj
          JOIN app.document_version_states AS dvs
            ON dvs.condominium_id = pj.condominium_id
            AND dvs.document_version_id = pj.document_version_id
          WHERE pj.condominium_id = $1 AND pj.document_version_id = $2
        `,
      [alamedaId, uploaded.documentVersionId]
    );

    expect(processed.rows).toEqual([
      {
        job_status: "completed",
        processing_status: "ready",
        page_count: "2",
        chunk_count: "2",
        extracted_text: "Regra da primeira pagina"
      }
    ]);
  });

  it("AC-6704: persiste e relê 300 páginas preenchidas sob RLS", async () => {
    const document = createLongPdfDocument();
    const context: AuthorizedCondominiumContext = {
      condominiumId: createCondominiumId(alamedaId),
      userId: userId as AuthorizedCondominiumContext["userId"],
      roleKey: "manager",
      membershipRevision: "v1",
      permissions: ["document:read", "document:upload"]
    };
    const storage = createPostgresPrivateDocumentStorage(pool);
    const content = renderFullPagePdf(document);
    const uploaded = await uploadDocument(
      storage,
      createPostgresDocumentUploadRepository(pool),
      context,
      {
        title: document.title,
        documentType: "other",
        content,
        validityConfirmed: true
      }
    );
    expect(
      await processQueuedJob(
        createPostgresProcessingJobQueue(pool),
        createScopedDocumentProcessor(
          createPostgresDocumentProcessingRepository(pool, storage),
          unavailableOcrAdapter
        )
      )
    ).toBe("processed");
    const reader = createPostgresDocumentAnalysisReader(pool);
    const [indexed] = await reader.readAuthorized(context, [uploaded.documentVersionId]);
    expect(indexed?.pages).toHaveLength(300);
    for (const [index, page] of document.pages.entries()) {
      expect(indexed!.pages[index]).toMatchObject({
        pageNumber: index + 1,
        extractedText: page.expectedText
      });
    }
    const counts = await pool.query<{
      total: string;
      indexes: string;
      first: number;
      last: number;
    }>(
      `SELECT count(*)::text AS total, count(DISTINCT chunk_index)::text AS indexes,
       min(chunk_index) AS first, max(chunk_index) AS last FROM app.document_chunks
       WHERE condominium_id = $1 AND document_version_id = $2`,
      [alamedaId, uploaded.documentVersionId]
    );
    expect(Number(counts.rows[0]!.total)).toBeGreaterThan(1000);
    expect(counts.rows[0]!.total).toBe(counts.rows[0]!.indexes);
    expect(counts.rows[0]!.first).toBe(0);
    expect(counts.rows[0]!.last).toBe(Number(counts.rows[0]!.total) - 1);
    const search = { query: "R0300", limit: 50, minimumQualityScore: 0.7, asOf: new Date() };
    const index = createPostgresScopedRetrievalIndex(pool);
    const candidates = await index.findAuthorizedCandidates(context, search);
    expect(
      candidates.some(
        (item) => item.documentVersionId === uploaded.documentVersionId && item.pageNumber === 300
      )
    ).toBe(true);
    const other = { ...context, condominiumId: createCondominiumId(bosqueId) };
    expect(await reader.readAuthorized(other, [uploaded.documentVersionId])).toEqual([]);
    expect(await index.findAuthorizedCandidates(other, search)).toEqual([]);
    expect(
      await storage.readOriginal({
        condominiumId: context.condominiumId,
        objectId: uploaded.storageObjectId
      })
    ).toEqual(content);
  }, 120_000);

  it("usa a API persistente e cria a segunda versão do mesmo documento", async () => {
    const app = createApi({
      membershipRepository: createPostgresMembershipRepository(pool),
      documentStorage: createPostgresPrivateDocumentStorage(pool),
      documentUploadRepository: createPostgresDocumentUploadRepository(pool)
    });
    const content = createSyntheticTextPdf();
    const headers = {
      "x-development-user-id": "sindico-sintetico",
      "x-document-title": "Convenção via API sintética",
      "x-document-type": "convention",
      "content-type": "application/pdf"
    };

    try {
      const first = await app.inject({
        method: "POST",
        url: `/v1/condominiums/${alamedaId}/documents`,
        headers,
        payload: content
      });
      expect(first.statusCode).toBe(202);
      const firstBody = first.json<{
        documentId: string;
        documentVersionId: string;
      }>();

      const second = await app.inject({
        method: "POST",
        url: `/v1/condominiums/${alamedaId}/documents`,
        headers: { ...headers, "x-document-id": firstBody.documentId },
        payload: content
      });
      expect(second.statusCode).toBe(202);
      expect(second.json<{ documentId: string }>().documentId).toBe(firstBody.documentId);

      const versions = await pool.query<{ version_number: number }>(
        "SELECT version_number FROM app.document_versions WHERE condominium_id = $1 AND document_id = $2 ORDER BY version_number",
        [alamedaId, firstBody.documentId]
      );
      expect(versions.rows.map((row) => Number(row.version_number))).toEqual([1, 2]);
    } finally {
      await app.close();
    }
  });

  it("recupera apenas evidências do condomínio selecionado", async () => {
    await pool.query(
      "INSERT INTO app.memberships (condominium_id, id, user_id, role_key, status, valid_from, revision) VALUES ($1, $2, $3, 'manager', 'active', now() - interval '1 day', 'v1')",
      [bosqueId, randomUUID(), userId]
    );

    async function insertReadyChunk(
      condominiumId: string,
      marker: string,
      profile?: EmbeddingProfile
    ): Promise<string> {
      const documentId = randomUUID();
      const versionId = randomUUID();
      const storageObjectId = randomUUID();
      const pageId = randomUUID();
      const chunkId = randomUUID();
      const content = `Regra sintética ${marker}`;
      const contentSha256 = createHash("sha256").update(content).digest("hex");
      const documentSha256 = "b".repeat(64);
      const mediaType = profile === undefined ? "application/pdf" : "image/jpeg";

      await pool.query(
        `
          INSERT INTO app.storage_objects (
            condominium_id, id, object_kind, storage_key, content_sha256,
            size_bytes, media_type, created_by_user_id
          ) VALUES ($1, $2, 'document_original', $3, $4, 1, $6, $5)
        `,
        [
          condominiumId,
          storageObjectId,
          `synthetic/${storageObjectId}`,
          documentSha256,
          userId,
          mediaType
        ]
      );
      await pool.query(
        `
          INSERT INTO app.documents (
            condominium_id, id, title, document_type, status, created_by_user_id
          ) VALUES ($1, $2, $3, 'convention', 'active', $4)
        `,
        [condominiumId, documentId, `Convenção ${marker}`, userId]
      );
      await pool.query(
        `
          INSERT INTO app.document_versions (
            condominium_id, id, document_id, version_number, storage_object_id,
            content_sha256, media_type, size_bytes, source_kind, uploaded_by_user_id
          ) VALUES ($1, $2, $3, 1, $4, $5, $7, 1, 'user_upload', $6)
        `,
        [condominiumId, versionId, documentId, storageObjectId, documentSha256, userId, mediaType]
      );
      await pool.query(
        `
          INSERT INTO app.document_version_states (
            condominium_id, document_version_id, processing_status, validity_status
          ) VALUES ($1, $2, 'ready', 'confirmed')
        `,
        [condominiumId, versionId]
      );
      await pool.query(
        `
          INSERT INTO app.document_pages (
            condominium_id, id, document_version_id, page_index, page_number,
            extracted_text, extraction_method, quality_score, content_sha256
          ) VALUES ($1, $2, $3, 0, 1, $4, $6, 1, $5)
        `,
        [
          condominiumId,
          pageId,
          versionId,
          content,
          contentSha256,
          profile === undefined ? "pdf_text" : "image_vision"
        ]
      );
      await pool.query(
        `
          INSERT INTO app.document_chunks (
            condominium_id, id, document_version_id, document_page_id,
            chunk_index, start_offset, end_offset, content, content_sha256,
            token_count, search_vector
          ) VALUES ($1, $2, $3, $4, 0, 0, $5, $6, $7, 3, to_tsvector('portuguese', $6))
        `,
        [
          condominiumId,
          chunkId,
          versionId,
          pageId,
          Array.from(content).length,
          content,
          contentSha256
        ]
      );
      if (profile !== undefined) {
        const values = Array.from({ length: profile.dimensions }, (_, index) =>
          index === 0 ? 1 : 0
        );
        await pool.query(
          `INSERT INTO app.document_chunk_embeddings (
          condominium_id, id, document_chunk_id, embedding_profile, provider_key,
          model_key, model_version, pipeline_version, dimensions, embedding, content_sha256
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::vector,$11)`,
          [
            condominiumId,
            randomUUID(),
            chunkId,
            profile.embeddingProfile,
            profile.providerKey,
            profile.modelKey,
            profile.modelVersion,
            profile.pipelineVersion,
            profile.dimensions,
            JSON.stringify(values),
            contentSha256
          ]
        );
      }
      return versionId;
    }

    const alamedaVersion = await insertReadyChunk(alamedaId, "ALAMEDA");
    const bosqueVersion = await insertReadyChunk(bosqueId, "BOSQUE");

    const index = createPostgresScopedRetrievalIndex(pool);
    const alamedaContext: AuthorizedCondominiumContext = {
      condominiumId: createCondominiumId(alamedaId),
      userId: userId as AuthorizedCondominiumContext["userId"],
      roleKey: "manager",
      membershipRevision: "v1",
      permissions: ["document:read", "document:upload"]
    };
    const bosqueContext = { ...alamedaContext, condominiumId: createCondominiumId(bosqueId) };
    const input = {
      query: "regra sintética",
      limit: 8,
      minimumQualityScore: 0.7,
      asOf: new Date("2026-09-01T00:00:00.000Z")
    };

    const alamedaEvidence = await index.findAuthorizedCandidates(alamedaContext, input);
    const bosqueEvidence = await index.findAuthorizedCandidates(bosqueContext, input);

    expect(alamedaEvidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          condominiumId: alamedaId,
          content: "Regra sintética ALAMEDA",
          sourceScope: "condominium"
        })
      ])
    );
    expect(bosqueEvidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          condominiumId: bosqueId,
          content: "Regra sintética BOSQUE",
          sourceScope: "condominium"
        })
      ])
    );
    expect(alamedaEvidence).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ condominiumId: bosqueId })])
    );
    expect(bosqueEvidence).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ condominiumId: alamedaId })])
    );
    const analysisReader = createPostgresDocumentAnalysisReader(pool);
    const analysisDocuments = await analysisReader.readAuthorized(alamedaContext, [
      alamedaVersion,
      bosqueVersion
    ]);
    expect(analysisDocuments).toHaveLength(1);
    expect(analysisDocuments[0]?.pages[0]?.extractedText).toBe("Regra sintética ALAMEDA");
    await pool.query(
      "UPDATE app.documents SET status = 'archived', archived_at = now() WHERE id = (SELECT document_id FROM app.document_versions WHERE id = $1)",
      [alamedaVersion]
    );
    expect(await analysisReader.readAuthorized(alamedaContext, [alamedaVersion])).toEqual([]);

    // Fixtures SQL sintéticas de dois espaços vetoriais; nenhum provedor é consultado.
    const imageVersions = new Map<string, string>();
    for (const profile of [openAiImageEmbeddingProfile, geminiImageEmbeddingProfile]) {
      imageVersions.set(
        profile.embeddingProfile,
        await insertReadyChunk(alamedaId, `FOTO ${profile.providerKey}`, profile)
      );
      await insertReadyChunk(bosqueId, `FOTO BOSQUE ${profile.providerKey}`, profile);
    }
    for (const profile of [openAiImageEmbeddingProfile, geminiImageEmbeddingProfile]) {
      let calls = 0;
      const images = createPostgresScopedRetrievalIndex(pool, undefined, {
        profile,
        async embed(input) {
          calls++;
          return {
            ...profile,
            contentSha256: input.contentSha256,
            values: Array.from({ length: profile.dimensions }, (_, index) => (index === 0 ? 1 : 0))
          };
        }
      });
      const selected = await images.findAuthorizedCandidates(alamedaContext, {
        ...input,
        query: "inexistentezz"
      });
      expect(calls).toBe(1);
      // A biblioteca legal autorizada pode acompanhar as fotos; só uma imagem do perfil ativo é elegível.
      const imageEvidence = selected.filter((item) => item.extractionMethod === "image_vision");
      expect(imageEvidence).toHaveLength(1);
      expect(selected.every((item) => item.condominiumId === alamedaId)).toBe(true);
      expect(imageEvidence[0]).toMatchObject({
        condominiumId: alamedaId,
        documentVersionId: imageVersions.get(profile.embeddingProfile),
        extractionMethod: "image_vision",
        semanticScore: 1
      });
    }
  });
});
