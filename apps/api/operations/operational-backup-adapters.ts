import { createHash } from "node:crypto";
import { lstat, open } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve } from "node:path";
import type { EncryptedBackupReceipt } from "./backup-archive.js";

const digest = /^[a-f0-9]{64}$/u;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const driveId = /^[A-Za-z0-9_-]{10,160}$/u;
const origin = "https://www.googleapis.com";
const chunkBytes = 8 * 1024 * 1024;
const maximumArchiveBytes = 32 * 1024 ** 3 + 16384;
const magic = Buffer.from("ALVITRABK1\n");
const fields = "id,name,mimeType,size,sha256Checksum,parents,trashed,appProperties";
const fail = () => new Error("Adaptador de backup não concluído; preserve os recibos privados.");
const iso = (value: string) =>
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: object, keys: readonly string[]) =>
  Object.keys(v).length === keys.length && keys.every((key) => Object.hasOwn(v, key));

export type OperationalPostgresSource = Readonly<{
  sourceRef: "alvitra-app";
  hostname: string;
  reviewedHostname: string;
  port: 5432;
  database: "postgres";
  username: string;
  passfilePath: string;
  caCertificatePath: string;
  pgDumpExecutable: string;
  stagingRoot: string;
}>;

/** Inert descriptor, not a runner. Never reads files/env, connects or grants roles. */
export function prepareOperationalPostgresDump(
  source: OperationalPostgresSource,
  snapshot: Readonly<{ id: string; snapshotAt: string; runDirectory: string }>,
  now: Date
) {
  const sourceKeys = [
    "sourceRef",
    "hostname",
    "reviewedHostname",
    "port",
    "database",
    "username",
    "passfilePath",
    "caCertificatePath",
    "pgDumpExecutable",
    "stagingRoot"
  ];
  const hostPattern = /^(?:db\.[a-z0-9]{20}\.supabase\.co|[a-z0-9-]+\.pooler\.supabase\.com)$/u;
  if (
    !exact(source, sourceKeys) ||
    !exact(snapshot, ["id", "snapshotAt", "runDirectory"]) ||
    source.sourceRef !== "alvitra-app" ||
    !hostPattern.test(source.hostname) ||
    source.hostname !== source.reviewedHostname ||
    source.port !== 5432 ||
    source.database !== "postgres" ||
    !/^[a-z][a-z0-9_.]{0,99}$/u.test(source.username) ||
    /^(?:postgres|supabase_admin|app_runtime|app_worker|app_ai_executor|service_role|anon|authenticated)(?:\.|$)/u.test(
      source.username
    ) ||
    ![
      source.passfilePath,
      source.caCertificatePath,
      source.pgDumpExecutable,
      source.stagingRoot,
      snapshot.runDirectory
    ].every(isAbsolute) ||
    new Set(
      [source.passfilePath, source.caCertificatePath, source.pgDumpExecutable].map((path) =>
        resolve(path)
      )
    ).size !== 3 ||
    !/^pg_dump(?:\.exe)?$/u.test(basename(source.pgDumpExecutable)) ||
    !/^[a-f0-9]{8}-[a-f0-9]{8}-[1-9][0-9]{0,9}$/iu.test(snapshot.id) ||
    !iso(snapshot.snapshotAt) ||
    !Number.isFinite(now.getTime()) ||
    Date.parse(snapshot.snapshotAt) > now.getTime() ||
    now.getTime() - Date.parse(snapshot.snapshotAt) >= 15 * 60000
  )
    throw fail();
  const inside = relative(resolve(source.stagingRoot), resolve(snapshot.runDirectory));
  if (
    !inside ||
    inside === ".." ||
    inside.startsWith(`..\\`) ||
    inside.startsWith("../") ||
    isAbsolute(inside) ||
    !/^alvitra-backup-[a-f0-9-]{36}$/u.test(basename(snapshot.runDirectory)) ||
    [source.passfilePath, source.caCertificatePath, source.pgDumpExecutable].some((path) => {
      const child = relative(resolve(snapshot.runDirectory), resolve(path));
      const outside =
        child === ".." || child.startsWith("../") || child.startsWith("..\\") || isAbsolute(child);
      return !outside;
    })
  )
    throw fail();
  return Object.freeze({
    executable: source.pgDumpExecutable,
    args: Object.freeze([
      "--no-password",
      "--format=custom",
      "--schema=app",
      "--strict-names",
      "--lock-wait-timeout=10s",
      `--snapshot=${snapshot.id}`,
      `--file=${resolve(snapshot.runDirectory, "app.dump")}`
    ]),
    environment: Object.freeze({
      PGHOST: source.hostname,
      PGPORT: String(source.port),
      PGDATABASE: source.database,
      PGUSER: source.username,
      PGPASSFILE: source.passfilePath,
      PGSSLMODE: "verify-full",
      PGSSLROOTCERT: source.caCertificatePath,
      PGCONNECT_TIMEOUT: "10",
      PGCLIENTENCODING: "UTF8",
      PGAPPNAME: "alvitra-backup-snapshot",
      LANG: "C",
      LC_ALL: "C"
    }),
    timeoutMilliseconds: 10 * 60000,
    shell: false,
    windowsHide: true,
    stagingMustBeExclusive: true,
    inventoryMustShareSnapshot: true,
    activationAuthorized: false as const
  });
}

type UploadRequest = Readonly<{
  sourceRef: string;
  folderId: string;
  backupId: string;
  archiveSha256: string;
  publicKeySha256: string;
  archiveBytes: number;
  policyRevision: string;
}>;
export type DriveBackupUploadOptions = Readonly<{
  archivePath: string;
  receipt: EncryptedBackupReceipt;
  folderId: string;
  expectedSourceRef: string;
  expectedPublicKeySha256: string;
  policyRevision: string;
  expiresAt: string;
  destinationPermissionsReviewed: boolean;
  authorize: (request: UploadRequest) => Promise<boolean>;
  /** Durable unique claim by sourceRef+backupId+archiveSha256; never reset by a policy revision. */
  claimDelivery: (request: UploadRequest) => Promise<boolean>;
  accessToken: () => Promise<string>;
  fetch: typeof fetch;
  saveCheckpoint: (
    checkpoint: Readonly<{
      backupId: string;
      archiveSha256: string;
      sessionUri: string;
      acknowledgedBytes: number;
    }>
  ) => Promise<void>;
  now: () => Date;
}>;
type Stage = "preflight" | "authorize" | "fence" | "initiate" | "checkpoint" | "chunk" | "verify";
export type DriveBackupUploadResult =
  | {
      code: "encrypted_backup_delivered";
      fileId: string;
      backupId: string;
      archiveSha256: string;
      archiveBytes: number;
      verifiedAt: string;
    }
  | { code: "encrypted_backup_delivery_failed"; stage: Stage; delivery: "not_sent" | "unknown" };

async function json(response: Response): Promise<unknown> {
  if (!response.body) throw fail();
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (bytes > 16384) throw fail();
      parts.push(chunk.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}
function sessionUri(value: string | null) {
  if (!value || value.length > 4096) throw fail();
  const url = new URL(value);
  if (
    url.origin !== origin ||
    url.username ||
    url.password ||
    url.hash ||
    url.pathname !== "/upload/drive/v3/files" ||
    url.searchParams.get("uploadType") !== "resumable" ||
    !url.searchParams.get("upload_id")
  )
    throw fail();
  return url.href;
}
async function readExactly(file: FileHandle, offset: number, size: number) {
  const bytes = new Uint8Array(size);
  let position = 0;
  while (position < size) {
    const result = await file.read(bytes, position, size - position, offset + position);
    if (!result.bytesRead) throw fail();
    position += result.bytesRead;
  }
  return bytes;
}
function verifyMetadata(value: unknown, options: DriveBackupUploadOptions, expectedId?: string) {
  const receipt = options.receipt;
  if (
    !object(value) ||
    !exact(value, fields.split(",")) ||
    typeof value.id !== "string" ||
    !driveId.test(value.id) ||
    (expectedId !== undefined && value.id !== expectedId) ||
    value.name !== `alvitra-backup-${receipt.backupId}.enc` ||
    value.mimeType !== "application/octet-stream" ||
    value.trashed !== false ||
    value.size !== String(receipt.archiveBytes) ||
    value.sha256Checksum !== receipt.archiveSha256 ||
    !Array.isArray(value.parents) ||
    value.parents.length !== 1 ||
    value.parents[0] !== options.folderId ||
    !object(value.appProperties) ||
    !exact(value.appProperties, ["backupId", "archiveSha256", "sourceRef", "snapshotAt"]) ||
    value.appProperties.backupId !== receipt.backupId ||
    value.appProperties.archiveSha256 !== receipt.archiveSha256 ||
    value.appProperties.sourceRef !== receipt.sourceRef ||
    value.appProperties.snapshotAt !== receipt.snapshotAt
  )
    throw fail();
  return value.id;
}

/** Inactive unless explicitly called with a reviewed authorizer and injected transport. No retry/default fetch. */
export async function uploadEncryptedBackupToDrive(
  options: DriveBackupUploadOptions
): Promise<DriveBackupUploadResult> {
  options = Object.freeze({ ...options, receipt: Object.freeze({ ...options.receipt }) });
  let stage: Stage = "preflight";
  let delivery: "not_sent" | "unknown" = "not_sent";
  let file: FileHandle | undefined;
  try {
    const { receipt } = options;
    if (
      !isAbsolute(options.archivePath) ||
      !driveId.test(options.folderId) ||
      !digest.test(options.policyRevision) ||
      !digest.test(options.expectedPublicKeySha256) ||
      receipt.version !== 1 ||
      !uuid.test(receipt.backupId) ||
      receipt.sourceRef !== options.expectedSourceRef ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/u.test(receipt.sourceRef) ||
      receipt.publicKeySha256 !== options.expectedPublicKeySha256 ||
      !digest.test(receipt.dumpSha256) ||
      !digest.test(receipt.archiveSha256) ||
      !iso(receipt.snapshotAt) ||
      !iso(options.expiresAt) ||
      !Number.isSafeInteger(receipt.archiveBytes) ||
      receipt.archiveBytes < magic.length ||
      receipt.archiveBytes > maximumArchiveBytes ||
      options.destinationPermissionsReviewed !== true ||
      ![
        options.authorize,
        options.claimDelivery,
        options.accessToken,
        options.fetch,
        options.saveCheckpoint,
        options.now
      ].every((v) => typeof v === "function")
    )
      throw fail();
    const uploadRequest = Object.freeze({
      sourceRef: receipt.sourceRef,
      folderId: options.folderId,
      backupId: receipt.backupId,
      archiveSha256: receipt.archiveSha256,
      publicKeySha256: receipt.publicKeySha256,
      archiveBytes: receipt.archiveBytes,
      policyRevision: options.policyRevision
    });
    const validTime = () => {
      const current = options.now().getTime();
      return (
        Number.isFinite(current) &&
        Date.parse(options.expiresAt) > current &&
        Date.parse(receipt.snapshotAt) <= current &&
        current - Date.parse(receipt.snapshotAt) < 60 * 60000
      );
    };
    const checkAuthorization = async () => {
      stage = "authorize";
      if (!validTime() || !(await options.authorize(uploadRequest)) || !validTime()) throw fail();
    };
    const authorized = async () => {
      await checkAuthorization();
      const token = await options.accessToken();
      if (
        typeof token !== "string" ||
        token.length > 16384 ||
        !/^[A-Za-z0-9._~+/-]+=*$/u.test(token)
      )
        throw fail();
      await checkAuthorization();
      return token;
    };
    await checkAuthorization();
    stage = "preflight";
    const stat = await lstat(options.archivePath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== receipt.archiveBytes) throw fail();
    file = await open(options.archivePath, "r");
    const opened = await file.stat();
    if (
      !opened.isFile() ||
      opened.size !== stat.size ||
      opened.ino !== stat.ino ||
      opened.dev !== stat.dev
    )
      throw fail();
    const hash = createHash("sha256");
    const approvedChunkHashes: string[] = [];
    for (let offset = 0; offset < stat.size; offset += chunkBytes) {
      const chunk = await readExactly(file, offset, Math.min(chunkBytes, stat.size - offset));
      if (offset === 0 && !Buffer.from(chunk.subarray(0, magic.length)).equals(magic)) throw fail();
      hash.update(chunk);
      approvedChunkHashes.push(createHash("sha256").update(chunk).digest("hex"));
    }
    if (hash.digest("hex") !== receipt.archiveSha256) throw fail();
    stage = "fence";
    delivery = "unknown";
    if ((await options.claimDelivery(uploadRequest)) !== true) throw fail();
    delivery = "not_sent";
    const request = async (url: string, init: RequestInit, nextStage: Stage) => {
      const token = await authorized();
      stage = nextStage;
      if (init.method === "POST") delivery = "unknown";
      return options.fetch(url, {
        ...init,
        redirect: "manual",
        signal: AbortSignal.timeout(60000),
        headers: { ...init.headers, Authorization: `Bearer ${token}` }
      });
    };
    const start = await request(
      `${origin}/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=${encodeURIComponent(fields)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": "application/octet-stream",
          "X-Upload-Content-Length": String(stat.size)
        },
        body: JSON.stringify({
          name: `alvitra-backup-${receipt.backupId}.enc`,
          mimeType: "application/octet-stream",
          parents: [options.folderId],
          appProperties: {
            backupId: receipt.backupId,
            archiveSha256: receipt.archiveSha256,
            sourceRef: receipt.sourceRef,
            snapshotAt: receipt.snapshotAt
          }
        })
      },
      "initiate"
    );
    if (start.status !== 200) throw fail();
    const session = sessionUri(start.headers.get("Location"));
    const checkpoint = async (acknowledgedBytes: number) => {
      stage = "checkpoint";
      await options.saveCheckpoint(
        Object.freeze({
          backupId: receipt.backupId,
          archiveSha256: receipt.archiveSha256,
          sessionUri: session,
          acknowledgedBytes
        })
      );
    };
    await checkpoint(0);
    let completedId: string | undefined;
    const transferred = createHash("sha256");
    for (let offset = 0; offset < stat.size; offset += chunkBytes) {
      stage = "chunk";
      const size = Math.min(chunkBytes, stat.size - offset);
      const bytes = await readExactly(file, offset, size);
      if (
        createHash("sha256").update(bytes).digest("hex") !==
        approvedChunkHashes[offset / chunkBytes]
      )
        throw fail();
      transferred.update(bytes);
      const response = await request(
        session,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Length": String(size),
            "Content-Range": `bytes ${offset}-${offset + size - 1}/${stat.size}`
          },
          body: bytes
        },
        "chunk"
      );
      if (offset + size < stat.size) {
        if (
          response.status !== 308 ||
          response.headers.get("Range") !== `bytes=0-${offset + size - 1}`
        )
          throw fail();
      } else {
        if (![200, 201].includes(response.status)) throw fail();
        stage = "verify";
        completedId = verifyMetadata(await json(response), options);
      }
      await checkpoint(offset + size);
    }
    if (!completedId || transferred.digest("hex") !== receipt.archiveSha256) throw fail();
    const metadata = await request(
      `${origin}/drive/v3/files/${completedId}?supportsAllDrives=true&fields=${encodeURIComponent(fields)}`,
      { method: "GET" },
      "verify"
    );
    if (metadata.status !== 200) throw fail();
    const fileId = verifyMetadata(await json(metadata), options, completedId);
    await checkAuthorization();
    stage = "verify";
    const verifiedMilliseconds = options.now().getTime();
    if (
      !Number.isFinite(verifiedMilliseconds) ||
      verifiedMilliseconds < Date.parse(receipt.snapshotAt) ||
      verifiedMilliseconds >= Date.parse(options.expiresAt) ||
      verifiedMilliseconds - Date.parse(receipt.snapshotAt) >= 60 * 60000
    )
      throw fail();
    const verifiedAt = new Date(verifiedMilliseconds).toISOString();
    return {
      code: "encrypted_backup_delivered",
      fileId,
      backupId: receipt.backupId,
      archiveSha256: receipt.archiveSha256,
      archiveBytes: receipt.archiveBytes,
      verifiedAt
    };
  } catch {
    return { code: "encrypted_backup_delivery_failed", stage, delivery };
  } finally {
    await file?.close().catch(() => undefined);
  }
}
