import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  prepareOperationalPostgresDump,
  uploadEncryptedBackupToDrive,
  type DriveBackupUploadOptions,
  type OperationalPostgresSource
} from "../../apps/api/operations/operational-backup-adapters.js";
import { backupCapacityEstimate } from "../../apps/api/operations/backup-capacity.js";

const directories: string[] = [];
const backupId = "00000000-0000-4000-8000-000000000001";
const date = "2026-12-03T12:01:00.000Z";
const token = "FICTITIOUS-TEST-TOKEN";
const session =
  "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=FICTITIOUS_PRIVATE_SESSION";
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
afterEach(async () => {
  for (const directory of directories.splice(0)) {
    expect(dirname(resolve(directory))).toBe(resolve(tmpdir()));
    expect(basename(directory)).toMatch(/^alvitra-operational-fixture-/u);
    await rm(directory, { recursive: true, force: true });
  }
});
function postgresFixture() {
  const directory = join(tmpdir(), "alvitra-operational-fixture-descriptor");
  const source: OperationalPostgresSource = {
    sourceRef: "alvitra-app",
    hostname: "db.abcdefghijklmnopqrst.supabase.co",
    reviewedHostname: "db.abcdefghijklmnopqrst.supabase.co",
    port: 5432,
    database: "postgres",
    username: "backup_operator",
    passfilePath: join(directory, "private.pgpass"),
    caCertificatePath: join(directory, "ca.pem"),
    pgDumpExecutable: join(directory, "pg_dump"),
    stagingRoot: join(directory, "staging")
  };
  const snapshot = {
    id: "00000003-0000001B-1",
    snapshotAt: "2026-12-03T12:00:00.000Z",
    runDirectory: join(source.stagingRoot, `alvitra-backup-${backupId}`)
  };
  return { source, snapshot };
}
async function fixture(size = 256) {
  const directory = await mkdtemp(join(tmpdir(), "alvitra-operational-fixture-"));
  directories.push(directory);
  const archivePath = join(directory, "invented.enc");
  const bytes = Buffer.alloc(size, 90);
  Buffer.from("ALVITRABK1\n").copy(bytes);
  await writeFile(archivePath, bytes);
  const receipt = {
    version: 1 as const,
    backupId,
    sourceRef: "alvitra-app",
    snapshotAt: "2026-12-03T12:00:00.000Z",
    dumpSha256: "a".repeat(64),
    archiveSha256: createHash("sha256").update(bytes).digest("hex"),
    archiveBytes: bytes.length,
    publicKeySha256: "c".repeat(64)
  };
  const metadata: Record<string, unknown> = {
    id: "FICTIONAL_BACKUP_FILE",
    name: `alvitra-backup-${backupId}.enc`,
    mimeType: "application/octet-stream",
    size: String(size),
    sha256Checksum: receipt.archiveSha256,
    parents: ["FICTIONAL_FOLDER_ID"],
    trashed: false,
    appProperties: {
      backupId,
      archiveSha256: receipt.archiveSha256,
      sourceRef: receipt.sourceRef,
      snapshotAt: receipt.snapshotAt
    }
  };
  const transport = vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.method === "POST")
      return new Response(null, { status: 200, headers: { Location: session } });
    if (init?.method === "PUT") {
      const range = new Headers(init.headers).get("Content-Range")!;
      const end = Number(/^bytes [0-9]+-([0-9]+)\//u.exec(range)?.[1]);
      return end + 1 === size
        ? json(metadata)
        : new Response(null, { status: 308, headers: { Range: `bytes=0-${end}` } });
    }
    return json(metadata);
  });
  const options = {
    archivePath,
    receipt,
    folderId: "FICTIONAL_FOLDER_ID",
    expectedSourceRef: "alvitra-app",
    expectedPublicKeySha256: receipt.publicKeySha256,
    policyRevision: "d".repeat(64),
    expiresAt: "2026-12-03T13:00:00.000Z",
    destinationPermissionsReviewed: true,
    authorize: vi.fn(async () => true),
    claimDelivery: vi.fn<DriveBackupUploadOptions["claimDelivery"]>(async () => true),
    accessToken: vi.fn(async () => token),
    fetch: transport,
    saveCheckpoint: vi.fn<DriveBackupUploadOptions["saveCheckpoint"]>(async () => {}),
    now: vi.fn(() => new Date(date))
  } satisfies DriveBackupUploadOptions;
  return { directory, bytes, receipt, metadata, transport, options };
}

it("AC-7021: descritor preserva snapshot/ACL e só usa passfile/TLS no ambiente mínimo", () => {
  const f = postgresFixture();
  const command = prepareOperationalPostgresDump(f.source, f.snapshot, new Date(date));
  expect(command.args).toEqual([
    "--no-password",
    "--format=custom",
    "--schema=app",
    "--strict-names",
    "--lock-wait-timeout=10s",
    "--snapshot=00000003-0000001B-1",
    `--file=${join(f.snapshot.runDirectory, "app.dump")}`
  ]);
  expect(command.environment).toMatchObject({
    PGSSLMODE: "verify-full",
    PGPASSFILE: f.source.passfilePath,
    PGSSLROOTCERT: f.source.caCertificatePath,
    PGHOST: f.source.hostname,
    PGPORT: "5432"
  });
  expect(command.environment).not.toHaveProperty("PGPASSWORD");
  expect(command.args.join(" ")).not.toMatch(/password=|--no-acl|--no-owner|--clean|--create/u);
  expect(command.activationAuthorized).toBe(false);
  expect(command.inventoryMustShareSnapshot).toBe(true);
  expect(command.stagingMustBeExclusive).toBe(true);
  expect(command.shell).toBe(false);
});
it.each([
  { hostname: "unreviewed.invalid" },
  { hostname: "127.0.0.1", reviewedHostname: "127.0.0.1" },
  { port: 6543 },
  { database: "another" },
  { username: "postgres" },
  { username: "app_runtime" },
  { username: "app_worker.abcdefghijklmnopqrst" },
  { username: "service_role" },
  { passfilePath: "relative" },
  { caCertificatePath: "relative" },
  { stagingRoot: "relative" },
  { pgDumpExecutable: "/bin/sh" },
  { sourceRef: "another" },
  { secret: "FICTITIOUS-NOT-TO-ECHO" }
])("AC-7021: origem não revisada ou descritor inseguro recusado (%#)", (patch) => {
  const f = postgresFixture();
  expect(() =>
    prepareOperationalPostgresDump(
      { ...f.source, ...patch } as OperationalPostgresSource,
      f.snapshot,
      new Date(date)
    )
  ).toThrow("Adaptador de backup não concluído");
});
it.each([
  { id: "invalid" },
  { snapshotAt: "invalid" },
  { snapshotAt: "2026-12-03T12:02:00.000Z" },
  { snapshotAt: "2026-12-03T11:00:00.000Z" },
  { runDirectory: "relative" },
  { runDirectory: join(tmpdir(), `alvitra-backup-${backupId}`) },
  { flags: "--clean" }
])("AC-7021: snapshot/staging inválido recusado (%#)", (patch) => {
  const f = postgresFixture();
  expect(() =>
    prepareOperationalPostgresDump(f.source, { ...f.snapshot, ...patch }, new Date(date))
  ).toThrow();
});
it("AC-7021: sessão pooler revisada aceita, credenciais dentro do staging recusadas", () => {
  const f = postgresFixture();
  expect(
    prepareOperationalPostgresDump(
      {
        ...f.source,
        hostname: "aws-0-us-west-2.pooler.supabase.com",
        reviewedHostname: "aws-0-us-west-2.pooler.supabase.com"
      },
      f.snapshot,
      new Date(date)
    ).environment.PGSSLMODE
  ).toBe("verify-full");
  expect(() =>
    prepareOperationalPostgresDump(
      { ...f.source, passfilePath: join(f.snapshot.runDirectory, "..secret") },
      f.snapshot,
      new Date(date)
    )
  ).toThrow();
  expect(() =>
    prepareOperationalPostgresDump(
      { ...f.source, passfilePath: f.source.caCertificatePath },
      f.snapshot,
      new Date(date)
    )
  ).toThrow();
});
it("AC-7022/7023: upload simulado envia somente bytes de fixture, metadados opacos e confirma SHA/parent", async () => {
  const f = await fixture();
  const result = await uploadEncryptedBackupToDrive(f.options);
  expect(result).toEqual({
    code: "encrypted_backup_delivered",
    fileId: "FICTIONAL_BACKUP_FILE",
    backupId,
    archiveSha256: f.receipt.archiveSha256,
    archiveBytes: 256,
    verifiedAt: date
  });
  expect(f.transport).toHaveBeenCalledTimes(3);
  expect(f.options.authorize).toHaveBeenCalledTimes(8);
  expect(f.options.saveCheckpoint).toHaveBeenCalledTimes(2);
  for (const [url, init] of f.transport.mock.calls) {
    expect(String(url).startsWith("https://www.googleapis.com/")).toBe(true);
    expect(init?.redirect).toBe("manual");
    expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${token}`);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  }
  const start = JSON.parse(String(f.transport.mock.calls[0]![1]!.body));
  expect(Object.keys(start)).toEqual(["name", "mimeType", "parents", "appProperties"]);
  expect(start.parents).toEqual([f.options.folderId]);
  expect(f.transport.mock.calls[1]![1]!.body).toEqual(new Uint8Array(f.bytes));
  expect(JSON.stringify(result)).not.toContain(token);
  expect(JSON.stringify(result)).not.toContain("FICTITIOUS_PRIVATE_SESSION");
});
it.each([
  "denied",
  "expired",
  "permissions",
  "hash",
  "key",
  "source",
  "size",
  "directory",
  "token"
])("AC-7022: %s impede o primeiro pedido", async (scenario) => {
  const f = await fixture();
  const options: DriveBackupUploadOptions = { ...f.options };
  if (scenario === "denied") f.options.authorize.mockResolvedValue(false);
  const patch =
    scenario === "expired"
      ? { expiresAt: date }
      : scenario === "permissions"
        ? { destinationPermissionsReviewed: false }
        : scenario === "hash"
          ? { receipt: { ...f.receipt, archiveSha256: "e".repeat(64) } }
          : scenario === "key"
            ? { expectedPublicKeySha256: "e".repeat(64) }
            : scenario === "source"
              ? { expectedSourceRef: "another" }
              : scenario === "size"
                ? { receipt: { ...f.receipt, archiveBytes: 257 } }
                : scenario === "directory"
                  ? { archivePath: f.directory }
                  : {};
  if (scenario === "token") f.options.accessToken.mockResolvedValue("PRIVATE\r\nTOKEN");
  expect(await uploadEncryptedBackupToDrive({ ...options, ...patch })).toMatchObject({
    code: "encrypted_backup_delivery_failed",
    delivery: "not_sent"
  });
  expect(f.transport).not.toHaveBeenCalled();
});
it("AC-7022: arquivo sem magic ou com hash divergente não é transmitido", async () => {
  const f = await fixture();
  const bytes = Buffer.alloc(256, 1);
  await writeFile(f.options.archivePath, bytes);
  expect(
    await uploadEncryptedBackupToDrive({
      ...f.options,
      receipt: { ...f.receipt, archiveSha256: createHash("sha256").update(bytes).digest("hex") }
    })
  ).toMatchObject({ delivery: "not_sent" });
  expect(f.transport).not.toHaveBeenCalled();
  expect(f.options.accessToken).not.toHaveBeenCalled();
});
it("AC-7022: revogação ou expiração durante obtenção do token impede o primeiro pedido", async () => {
  const revoked = await fixture();
  revoked.options.accessToken.mockImplementation(async () => {
    revoked.options.authorize.mockResolvedValue(false);
    return token;
  });
  expect(await uploadEncryptedBackupToDrive(revoked.options)).toMatchObject({
    stage: "authorize",
    delivery: "not_sent"
  });
  expect(revoked.transport).not.toHaveBeenCalled();
  const expired = await fixture();
  expired.options.accessToken.mockImplementation(async () => {
    expired.options.now.mockReturnValue(new Date("2026-12-03T13:00:00.000Z"));
    return token;
  });
  expect(await uploadEncryptedBackupToDrive(expired.options)).toMatchObject({
    stage: "authorize",
    delivery: "not_sent"
  });
  expect(expired.transport).not.toHaveBeenCalled();
  const slowAuthorization = await fixture();
  let checks = 0;
  slowAuthorization.options.authorize.mockImplementation(async () => {
    if (++checks === 3)
      slowAuthorization.options.now.mockReturnValue(new Date("2026-12-03T13:00:00.000Z"));
    return true;
  });
  expect(await uploadEncryptedBackupToDrive(slowAuthorization.options)).toMatchObject({
    stage: "authorize",
    delivery: "not_sent"
  });
  expect(slowAuthorization.transport).not.toHaveBeenCalled();
});
it.each([
  "http://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=fake",
  "https://www.googleapis.com.attacker.invalid/upload/drive/v3/files?uploadType=resumable&upload_id=fake",
  "https://www.googleapis.com/other?uploadType=resumable&upload_id=fake",
  "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable",
  "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=fake#fragment"
])("AC-7022: sessão fora do contrato não recebe bytes (%#)", async (location) => {
  const f = await fixture();
  f.transport.mockResolvedValueOnce(
    new Response(null, { status: 200, headers: { Location: location } })
  );
  expect(await uploadEncryptedBackupToDrive(f.options)).toMatchObject({ delivery: "unknown" });
  expect(f.transport).toHaveBeenCalledTimes(1);
  expect(f.options.saveCheckpoint).not.toHaveBeenCalled();
});
it("AC-7022: checkpoint falho ou revogação após criação não envia bloco", async () => {
  const f = await fixture();
  f.options.saveCheckpoint.mockRejectedValueOnce(Error(`PRIVATE ${session} ${token}`));
  const result = await uploadEncryptedBackupToDrive(f.options);
  expect(result).toMatchObject({
    code: "encrypted_backup_delivery_failed",
    stage: "checkpoint",
    delivery: "unknown"
  });
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|FICTITIOUS/u);
  expect(f.transport).toHaveBeenCalledTimes(1);
  const second = await fixture();
  second.options.authorize
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(true)
    .mockResolvedValue(false);
  expect(await uploadEncryptedBackupToDrive(second.options)).toMatchObject({
    stage: "authorize",
    delivery: "unknown"
  });
  expect(second.transport).toHaveBeenCalledTimes(1);
});
it("AC-7023: blocos8MiB respeitam Content-Range e ACK308 antes do bloco seguinte", async () => {
  const f = await fixture(8 * 1024 * 1024 + 19);
  expect((await uploadEncryptedBackupToDrive(f.options)).code).toBe("encrypted_backup_delivered");
  expect(f.transport).toHaveBeenCalledTimes(4);
  expect(new Headers(f.transport.mock.calls[1]![1]!.headers).get("Content-Range")).toBe(
    `bytes 0-8388607/${f.bytes.length}`
  );
  expect(new Headers(f.transport.mock.calls[2]![1]!.headers).get("Content-Range")).toBe(
    `bytes 8388608-${f.bytes.length - 1}/${f.bytes.length}`
  );
  expect(
    f.options.saveCheckpoint.mock.calls.map(
      (call) => (call[0] as { acknowledgedBytes: number }).acknowledgedBytes
    )
  ).toEqual([0, 8388608, f.bytes.length]);
});
it("AC-7023: ACK308 divergente não avança nem repete criação/bloco", async () => {
  const f = await fixture(8 * 1024 * 1024 + 19);
  f.transport
    .mockResolvedValueOnce(new Response(null, { status: 200, headers: { Location: session } }))
    .mockResolvedValueOnce(new Response(null, { status: 308, headers: { Range: "bytes=0-3" } }));
  expect(await uploadEncryptedBackupToDrive(f.options)).toMatchObject({
    delivery: "unknown",
    stage: "chunk"
  });
  expect(f.transport).toHaveBeenCalledTimes(2);
});
it("AC-7023: ACK perdido não provoca retry e erro não revela token/sessão", async () => {
  const f = await fixture();
  f.transport
    .mockResolvedValueOnce(new Response(null, { status: 200, headers: { Location: session } }))
    .mockRejectedValueOnce(Error(`PRIVATE ${session} ${token}`));
  const result = await uploadEncryptedBackupToDrive(f.options);
  expect(result).toMatchObject({ delivery: "unknown", stage: "chunk" });
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|FICTITIOUS/u);
  expect(f.transport).toHaveBeenCalledTimes(2);
});
it("AC-7023: fence compartilhado simulado nega novo POST após ACK perdido, inclusive outra revisão", async () => {
  const f = await fixture();
  const claimed = new Set<string>();
  f.options.claimDelivery.mockImplementation(async (request) => {
    const identity = JSON.stringify([request.sourceRef, request.backupId, request.archiveSha256]);
    if (claimed.has(identity)) return false;
    claimed.add(identity);
    return true;
  });
  f.transport
    .mockResolvedValueOnce(new Response(null, { status: 200, headers: { Location: session } }))
    .mockRejectedValueOnce(Error("FICTITIOUS ACK LOST"));
  expect(await uploadEncryptedBackupToDrive(f.options)).toMatchObject({
    delivery: "unknown",
    stage: "chunk"
  });
  expect(
    await uploadEncryptedBackupToDrive({ ...f.options, policyRevision: "e".repeat(64) })
  ).toMatchObject({ delivery: "unknown", stage: "fence" });
  expect(f.transport).toHaveBeenCalledTimes(2);
  expect(f.options.claimDelivery).toHaveBeenCalledTimes(2);
  expect(claimed.size).toBe(1);
});
it("AC-7023: claim sem confirmação não faz POST nem presume liberação do fence", async () => {
  const f = await fixture();
  f.options.claimDelivery.mockRejectedValue(Error(`PRIVATE ${token}`));
  const result = await uploadEncryptedBackupToDrive(f.options);
  expect(result).toMatchObject({ delivery: "unknown", stage: "fence" });
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|FICTITIOUS/u);
  expect(f.transport).not.toHaveBeenCalled();
  expect(f.options.accessToken).not.toHaveBeenCalled();
});
it.each([
  { sha256Checksum: undefined },
  { sha256Checksum: "f".repeat(64) },
  { size: "255" },
  { id: "invalid" },
  { name: "documento-do-condominio.pdf" },
  { parents: ["another-folder"] },
  { parents: ["FICTIONAL_FOLDER_ID", "another-folder"] },
  { mimeType: "application/vnd.google-apps.document" },
  { trashed: true },
  { appProperties: {} },
  { unknown: "unexpected" }
])("AC-7023: resposta final sem prova exata não confirma entrega (%#)", async (patch) => {
  const f = await fixture();
  Object.assign(f.metadata, patch);
  expect(await uploadEncryptedBackupToDrive(f.options)).toMatchObject({
    delivery: "unknown",
    stage: "verify"
  });
  expect(f.transport).toHaveBeenCalledTimes(2);
});
it("AC-7023: GET atual deve corresponder ao ID final e resposta tem limite de tamanho", async () => {
  const f = await fixture();
  const normal = f.transport.getMockImplementation()!;
  f.transport.mockImplementation(async (url, init) =>
    init?.method === "GET"
      ? json({ ...f.metadata, id: "DIFFERENT_FICTIONAL_FILE" })
      : normal(url, init)
  );
  expect(await uploadEncryptedBackupToDrive(f.options)).toMatchObject({
    delivery: "unknown",
    stage: "verify"
  });
  const second = await fixture();
  second.transport
    .mockResolvedValueOnce(new Response(null, { status: 200, headers: { Location: session } }))
    .mockResolvedValueOnce(json({ padding: "x".repeat(17000) }));
  expect(await uploadEncryptedBackupToDrive(second.options)).toMatchObject({
    delivery: "unknown",
    stage: "verify"
  });
});

it("AC-7023 P2-file: alteração same-size após POST é negada antes do primeiro PUT", async () => {
  const f = await fixture();
  const normal = f.transport.getMockImplementation()!;
  f.transport.mockImplementation(async (url, init) => {
    const response = await normal(url, init);
    if (init?.method === "POST") {
      const changed = Buffer.from(f.bytes);
      changed[30] = changed[30]! ^ 1;
      await writeFile(f.options.archivePath, changed);
    }
    return response;
  });
  const result = await uploadEncryptedBackupToDrive(f.options);
  expect(result).toMatchObject({ code: "encrypted_backup_delivery_failed", delivery: "unknown" });
  expect(f.transport.mock.calls.filter((call) => call[1]?.method === "PUT")).toHaveLength(0);
  expect(f.transport).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|FICTITIOUS/u);
});

it("AC-7023 P2-final-auth: revogação na resposta GET impede confirmação final", async () => {
  const f = await fixture();
  const normal = f.transport.getMockImplementation()!;
  f.transport.mockImplementation(async (url, init) => {
    const response = await normal(url, init);
    if (init?.method === "GET") f.options.authorize.mockResolvedValue(false);
    return response;
  });
  expect(await uploadEncryptedBackupToDrive(f.options)).toMatchObject({
    code: "encrypted_backup_delivery_failed",
    delivery: "unknown",
    stage: "authorize"
  });
  expect(f.transport).toHaveBeenCalledTimes(3);
  expect(f.transport.mock.calls.filter((call) => call[1]?.method === "POST")).toHaveLength(1);
});

it("AC-7023 P2-final-clock: relógio anterior ao snapshot no GET ou captura final não confirma", async () => {
  const f = await fixture();
  const beforeSnapshot = "2026-12-03T11:59:59.999Z";
  const normal = f.transport.getMockImplementation()!;
  f.transport.mockImplementation(async (url, init) => {
    const response = await normal(url, init);
    if (init?.method === "GET") f.options.now.mockReturnValue(new Date(beforeSnapshot));
    return response;
  });
  expect(await uploadEncryptedBackupToDrive(f.options)).toMatchObject({
    code: "encrypted_backup_delivery_failed",
    delivery: "unknown"
  });
  expect(f.transport).toHaveBeenCalledTimes(3);
  const finalCapture = await fixture();
  const finalNormal = finalCapture.transport.getMockImplementation()!;
  let getReturned = false;
  finalCapture.transport.mockImplementation(async (url, init) => {
    const response = await finalNormal(url, init);
    if (init?.method === "GET") getReturned = true;
    return response;
  });
  finalCapture.options.authorize.mockImplementation(async () => {
    if (getReturned) {
      let reads = 0;
      finalCapture.options.now.mockImplementation(
        () => new Date(++reads === 1 ? date : beforeSnapshot)
      );
    }
    return true;
  });
  expect(await uploadEncryptedBackupToDrive(finalCapture.options)).toMatchObject({
    code: "encrypted_backup_delivery_failed",
    delivery: "unknown",
    stage: "verify"
  });
  expect(finalCapture.transport).toHaveBeenCalledTimes(3);
});
it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])(
  "AC-7024: capacidade exige tamanho medido válido (%#)",
  (bytes) => {
    expect(() => backupCapacityEstimate(bytes)).toThrow();
  }
);
it("AC-7024: capacidade explicita96cópias/dia e672/7dias, sem purga ou aprovação", () => {
  expect(backupCapacityEstimate(1024)).toEqual({
    encryptedArchiveBytes: 1024,
    copiesPerDay: 96,
    proposalRetentionDays: 7,
    copiesForRetention: 672,
    minimumTransferBytesPerDay: 98304,
    minimumRetainedBytes: 688128,
    destinationBytesWithTwentyPercentMargin: 825754,
    minimumStagingBytes: 2048,
    retentionApproved: false,
    automaticDeletion: false,
    activationAuthorized: false
  });
});

it("AC-7024: propostas conservam janela e rotina desativadas, orçamento sintético e IDs pendentes", async () => {
  const online = JSON.parse(
    await readFile(
      resolve("infrastructure/pilot/synthetic-online-window-proposal.2026-12-03.json"),
      "utf8"
    )
  );
  const backup = JSON.parse(
    await readFile(
      resolve("infrastructure/pilot/operational-backup-proposal.2026-12-03.json"),
      "utf8"
    )
  );
  expect(online).toMatchObject({
    approved: false,
    activationAuthorized: false,
    startsAt: null,
    proposedEndsAt: "2026-12-04T21:00:00.000Z",
    dataPolicyRevision: "synthetic-only",
    allowedUserIds: [],
    allowedDocumentHashes: [],
    participants: { syndics: 2, administrators: 6, condominiums: 2 },
    syntheticBudget: {
      existingDailyCeiling: 100,
      illustrativeMaximumNewReservations: 80,
      existingReceiptsPreserved: true,
      existingReservationsPreserved: true,
      realPilotBudgetDefinedByThisProposal: false
    }
  });
  const calls = online.maximumHostedAiCalls;
  expect(
    calls.setup +
      calls.documentQuestions +
      calls.publicWebResearch +
      calls.ocrSinglePageDocuments +
      calls.authoringDraftAndReview
  ).toBe(calls.total);
  expect(calls.total).toBe(16);
  expect(backup).toMatchObject({
    enabled: false,
    activationAuthorized: false,
    firstRun: "one-synthetic-copy-and-isolated-restore",
    executorProposal: {
      newServiceCreationAuthorized: false,
      scheduleUtc: null,
      recurrenceEnabled: false,
      apiOrDocumentWorkerReceivesBackupCredential: false
    },
    firstSyntheticRunLimits: { copies: 1, aiCalls: 0, realClientData: false },
    retentionProposal: { approved: false, automaticDeletion: false },
    measurements: { encryptedArchiveBytes: null },
    activationApprovalReference: null
  });
});

it("AC-7024: SQL de papel é somente comentário e preflight contém transação somente leitura", async () => {
  const proposal = await readFile(
    resolve("infrastructure/operations/backup-reader-role.PROPOSAL.sql"),
    "utf8"
  );
  const preflight = await readFile(
    resolve("infrastructure/operations/backup-source-preflight.sql"),
    "utf8"
  );
  const removeComments = (text: string) =>
    text
      .replace(/\/\*[\s\S]*?\*\//gu, "")
      .replace(/--[^\n]*/gu, "")
      .trim();
  expect(removeComments(proposal)).toBe("");
  expect(removeComments(preflight)).toMatch(/^BEGIN READ ONLY;/u);
  expect(removeComments(preflight)).not.toMatch(
    /\b(?:prosrc|probin|rolpassword|pg_authid)\b|\b(?:vault|net|cron)\.[a-z_]/iu
  );
  expect(removeComments(preflight)).toContain("public_volatile_or_definer_functions");
  expect(removeComments(preflight)).not.toMatch(
    /\b(?:CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|INSERT|UPDATE|DELETE)\b/iu
  );
  expect(removeComments(preflight)).toMatch(/COMMIT;$/u);
});
