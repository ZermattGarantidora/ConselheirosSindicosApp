import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { createApi } from "../../apps/api/app/create-api.js";
import { createApiOperationControl } from "../../apps/api/app/operation-control.js";
import { createInMemoryConversationStore } from "../../apps/api/answers/conversation-store.js";
import { createInMemoryChatRepository } from "../../apps/api/chats/chat-repository.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import { createDevelopmentDocumentMemory } from "../../apps/api/documents/development-document-memory.js";
import { createDevelopmentDocumentUploadRepository } from "../../apps/api/documents/development-document-upload-repository.js";
import {
  createLargeDocumentUploadController,
  type LargeOriginalPolicyRepository
} from "../../apps/api/documents/large-document-upload.js";
import { createLocalPrivateDocumentStorage } from "../../apps/api/documents/private-document-storage.js";
import {
  createUserId,
  resolveAuthorizedCondominiumContext,
  type Membership,
  type MembershipRepository
} from "../../apps/api/identity/authorized-condominium-context.js";
import {
  budgetDigest,
  mutateBudgetLedger,
  type BudgetLedger,
  type OperationBudgetStore
} from "../../apps/api/security/operation-budget.js";

export const largeFixtureUser = createUserId("11111111-1111-4111-8111-111111111111");
export const largeFixtureAdvisor = createUserId("33333333-3333-4333-8333-333333333333");
export const largeFixtureCondominium = createCondominiumId("22222222-2222-4222-8222-222222222222");
export const largeFixtureOtherCondominium = createCondominiumId(
  "44444444-4444-4444-8444-444444444444"
);
export const largeFixtureChat = "55555555-5555-4555-8555-555555555555";
export const largeFixtureOtherChat = "66666666-6666-4666-8666-666666666666";
export const largeFixtureHash = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
let cachedPdf: Buffer | undefined;
/** PDF válido, misto, gabarito textual conhecido; objeto não referenciado cria o tamanho >25MiB. */
export function createLargeSyntheticPdf(): Buffer {
  if (cachedPdf) return cachedPdf;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
  ];
  const text = "BT /F1 12 Tf 30 90 Td (Synthetic large original) Tj ET";
  objects.push(
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Length 16 >>\nstream\nq 0 0 10 10 re S\nendstream"
  );
  const padding = "x".repeat(25 * 1024 * 1024);
  objects.push(`<< /Length ${padding.length} >>\nstream\n${padding}\nendstream`);
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf +=
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets
      .slice(1)
      .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
      .join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  cachedPdf = Buffer.from(pdf);
  return cachedPdf;
}

export async function createLargeDocumentApiFixture(
  options: Readonly<{
    enabled?: boolean;
    admissionMode?: "exact_original" | "authorized_member";
    timeoutMs?: number;
    residentBytes?: () => number;
    content?: Buffer;
    processing?: boolean;
    onPolicyRead?: (count: number) => void;
  }> = {}
) {
  const content = options.content ?? createLargeSyntheticPdf();
  const parent = resolve(".local/large-api-fixtures");
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(join(parent, "fixture-")),
    stagingRoot = join(directory, "staging");
  const now = () => new Date();
  const state = {
    active: true,
    approved: true,
    writes: 0,
    policyReads: 0,
    revision: "synthetic-v1",
    originals: [
      {
        contentSha256: largeFixtureHash(content),
        sizeBytes: content.length,
        validUntil: new Date(Date.now() + 60_000).toISOString()
      }
    ]
  };
  const memberships: MembershipRepository = {
    async findMembership(input) {
      if (
        ![largeFixtureUser, largeFixtureAdvisor].includes(input.userId) ||
        ![largeFixtureCondominium, largeFixtureOtherCondominium].includes(input.condominiumId)
      )
        return undefined;
      return {
        userId: input.userId,
        condominiumId: input.condominiumId,
        status: state.active ? "active" : "revoked",
        roleKey: input.userId === largeFixtureAdvisor ? "advisor" : "manager",
        validFrom: new Date(0),
        revision: state.revision
      } as Membership;
    }
  };
  const context = await resolveAuthorizedCondominiumContext(memberships, {
    userId: largeFixtureUser,
    condominiumId: largeFixtureCondominium,
    now: now()
  });
  const otherContext = await resolveAuthorizedCondominiumContext(memberships, {
    userId: largeFixtureUser,
    condominiumId: largeFixtureOtherCondominium,
    now: now()
  });
  const chats = createInMemoryChatRepository(now);
  await chats.create(context, { id: largeFixtureChat, title: "Conversa fictícia" });
  await chats.create(otherContext, {
    id: largeFixtureOtherChat,
    title: "Outro condomínio fictício"
  });
  const privateStorage = createLocalPrivateDocumentStorage(join(directory, "originals"));
  const storage = {
    ...privateStorage,
    async storeOriginal(input: Parameters<typeof privateStorage.storeOriginal>[0]) {
      state.writes++;
      return privateStorage.storeOriginal(input);
    }
  };
  const repository = createDevelopmentDocumentUploadRepository(),
    memory = createDevelopmentDocumentMemory();
  const policy: LargeOriginalPolicyRepository = {
    async read() {
      state.policyReads++;
      options.onPolicyRead?.(state.policyReads);
      return {
        enabled: state.approved,
        maximumBytes: 160 * 1024 * 1024,
        ...(options.admissionMode === undefined ? {} : { admissionMode: options.admissionMode }),
        originals: [...state.originals]
      };
    }
  };
  const controller = createLargeDocumentUploadController({
    enabled: options.enabled ?? true,
    stagingRoot,
    policy,
    maximumResidentBytes: 1024 * 1024 * 1024,
    residentBytes: options.residentBytes ?? (() => 0),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs })
  });
  // Mock explícito de durabilidade: exercita protocolo/recibos reais em memória, não PostgreSQL.
  const journal = { ...createInMemoryConversationStore(), durable: true };
  const revision = budgetDigest("synthetic-large-fixture");
  const ledger: BudgetLedger = {
    policy: {
      enabled: true,
      revision,
      currency: "USD",
      scopeDailyCost: 20,
      globalDailyCost: 20,
      scopeDailyOperations: 100,
      globalDailyOperations: 100,
      scopeConcurrent: 1,
      globalConcurrent: 1
    },
    receipts: []
  };
  const operationStore: OperationBudgetStore = {
    mutate: async (action, request, details) =>
      mutateBudgetLedger(ledger, action, request, details ?? {}, now())
  };
  const control = createApiOperationControl({
    store: operationStore,
    policyRevision: revision,
    maximumCostMicrounits: { setup: 0, question: 0, upload: 0 },
    authorize: async () => true
  });
  const app = createApi({
    membershipRepository: memberships,
    chatRepository: chats,
    conversationStore: journal,
    operationControl: control,
    documentStorage: storage,
    documentUploadRepository: repository,
    documentCatalogRepository: repository,
    largeDocumentUploads: controller,
    ...(options.processing === false ? {} : { developmentDocumentMemory: memory }),
    now
  });
  const headers = (requestId = randomUUID(), condominium = largeFixtureCondominium) => ({
    "content-type": "application/pdf",
    "content-length": String(content.length),
    "x-document-size": String(content.length),
    "x-document-title": "PDF-ficticio-grande",
    "x-document-type": "other",
    "x-chat-id": condominium === largeFixtureCondominium ? largeFixtureChat : largeFixtureOtherChat,
    "x-conversation-request-id": requestId,
    "x-development-user-id": largeFixtureUser
  });
  const stream = (bytes = content) =>
    Readable.from(
      (function* () {
        for (let offset = 0; offset < bytes.length; offset += 65536)
          yield bytes.subarray(offset, offset + 65536);
      })()
    );
  return {
    app,
    content,
    context,
    otherContext,
    state,
    headers,
    stream,
    memory,
    repository,
    journal,
    ledger,
    storage,
    stagingRoot,
    url: `/v1/condominiums/${largeFixtureCondominium}/documents`,
    async stagingEntries() {
      return readdir(stagingRoot).catch(() => []);
    },
    async close() {
      await app.close();
      if (dirname(directory) !== parent || !basename(directory).startsWith("fixture-"))
        throw new Error("Raiz de fixture inválida.");
      await rm(directory, { recursive: true, force: true });
    }
  };
}
