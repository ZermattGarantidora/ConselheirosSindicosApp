import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { Readable } from "node:stream";
import {
  AccessDeniedError,
  type AuthorizedCondominiumContext
} from "../identity/authorized-condominium-context.js";
import {
  createBoundedLocalPdfStorage,
  maximumOriginalBlockBytes,
  type PrivatePdfReference
} from "./bounded-private-pdf.js";
import {
  largePdfUploadTimeoutMs,
  maximumLargePdfUploadBytes,
  standardDocxUploadBytes,
  standardImageUploadBytes,
  standardPdfUploadBytes,
  uploadCapabilitiesTtlMs,
  type DocumentUploadCapabilities
} from "../../shared/large-document-upload.js";

export type LargeOriginalApproval = Readonly<{
  contentSha256: string;
  sizeBytes: number;
  validUntil: string;
}>;
export type LargeOriginalPolicy = Readonly<{
  enabled: boolean;
  maximumBytes: number;
  admissionMode?: "exact_original" | "authorized_member";
  originals: readonly LargeOriginalApproval[];
}>;
export interface LargeOriginalPolicyRepository {
  read(context: AuthorizedCondominiumContext): Promise<LargeOriginalPolicy>;
}
export class LargeDocumentUploadError extends Error {
  constructor(
    public readonly code:
      | "large_upload_disabled"
      | "large_upload_busy"
      | "large_upload_memory"
      | "large_upload_not_authorized"
      | "large_upload_timeout"
      | "large_upload_integrity"
      | "large_upload_invalid"
      | "large_upload_unavailable",
    public readonly statusCode: 400 | 401 | 403 | 408 | 413 | 422 | 503
  ) {
    super(
      statusCode === 503
        ? "O envio está ocupado ou indisponível. Aguarde e tente novamente."
        : statusCode === 408
          ? "O envio foi interrompido ou excedeu o prazo. Verifique a confirmação antes de tentar novamente."
          : statusCode === 413
            ? "O arquivo excede o limite de envio disponível."
            : statusCode === 422
              ? "Os bytes recebidos não correspondem ao original autorizado."
              : "O arquivo grande não foi autorizado neste contexto."
    );
    this.name = "LargeDocumentUploadError";
  }
}

type ContextReader = () => Promise<AuthorizedCondominiumContext>;
type AdmissionInput = Readonly<{
  expectedBytes: number;
  mediaType: string;
  requestId?: string;
  chatId?: string;
}>;
const same = (left: AuthorizedCondominiumContext, right: AuthorizedCondominiumContext) =>
  left.userId === right.userId &&
  left.condominiumId === right.condominiumId &&
  left.membershipRevision === right.membershipRevision &&
  right.permissions.includes("document:upload");
let activeUpload: symbol | undefined;
const stagedOwners = new WeakMap<object, LargeDocumentUploadAdmission>();
export function stagedLargeDocumentAdmission(
  value: unknown
): LargeDocumentUploadAdmission | undefined {
  return typeof value === "object" && value !== null ? stagedOwners.get(value) : undefined;
}
export interface LargeDocumentUploadAdmission {
  readonly large: boolean;
  readonly signal: AbortSignal;
  readonly expectedBytes: number;
  stage(payload: Readable): Promise<object>;
  materialize(): Promise<Buffer>;
  assert(
    context: AuthorizedCondominiumContext,
    contentSha256: string,
    bytes: number
  ): Promise<void>;
  abort(): void;
  finish(): Promise<void>;
}

async function* boundedBlocks(payload: Readable): AsyncGenerator<Uint8Array> {
  let block = Buffer.alloc(maximumOriginalBlockBytes),
    used = 0;
  for await (const raw of payload) {
    if (!(raw instanceof Uint8Array))
      throw new LargeDocumentUploadError("large_upload_integrity", 422);
    for (let offset = 0; offset < raw.length;) {
      const length = Math.min(block.length - used, raw.length - offset);
      block.set(raw.subarray(offset, offset + length), used);
      used += length;
      offset += length;
      if (used === block.length) {
        yield block;
        block = Buffer.alloc(maximumOriginalBlockBytes);
        used = 0;
      }
    }
  }
  if (used) yield block.subarray(0, used);
}

export type LargeDocumentUploadController = Readonly<{
  enabled: boolean;
  capabilities(
    context: AuthorizedCondominiumContext,
    replayReady: boolean
  ): Promise<DocumentUploadCapabilities>;
  begin(
    context: AuthorizedCondominiumContext,
    input: AdmissionInput,
    current: ContextReader,
    beforePersistence: ContextReader,
    replayReady: boolean
  ): Promise<LargeDocumentUploadAdmission>;
}>;

export function createLargeDocumentUploadController(
  options: Readonly<{
    enabled?: boolean;
    stagingRoot?: string;
    policy?: LargeOriginalPolicyRepository;
    maximumResidentBytes?: number;
    residentBytes?: () => number;
    now?: () => number;
    timeoutMs?: number;
  }> = {}
): LargeDocumentUploadController {
  const enabled = options.enabled === true;
  const timeoutMs = options.timeoutMs ?? largePdfUploadTimeoutMs;
  if (
    enabled &&
    (!options.policy ||
      !options.stagingRoot ||
      !Number.isSafeInteger(options.maximumResidentBytes) ||
      options.maximumResidentBytes! < 512 * 1024 * 1024 ||
      !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 10 ||
      timeoutMs > largePdfUploadTimeoutMs)
  )
    throw new Error("Configuração de ingresso documental incompleta.");
  const root = resolve(options.stagingRoot ?? ".local/disabled-large-documents");
  const now = options.now ?? Date.now,
    rss = options.residentBytes ?? (() => process.memoryUsage().rss);
  const policy = async (context: AuthorizedCondominiumContext): Promise<LargeOriginalPolicy> => {
    try {
      const value = await options.policy!.read(context);
      if (
        typeof value.enabled !== "boolean" ||
        !Number.isSafeInteger(value.maximumBytes) ||
        (value.admissionMode !== undefined &&
          value.admissionMode !== "exact_original" &&
          value.admissionMode !== "authorized_member") ||
        value.maximumBytes < standardPdfUploadBytes ||
        value.maximumBytes > maximumLargePdfUploadBytes ||
        value.originals.length > 32
      )
        throw new Error();
      const originals = value.originals.map((item) => Object.freeze({ ...item }));
      if (
        originals.some(
          (item) =>
            !/^[a-f0-9]{64}$/u.test(item.contentSha256) ||
            !Number.isSafeInteger(item.sizeBytes) ||
            item.sizeBytes <= standardPdfUploadBytes ||
            item.sizeBytes > value.maximumBytes ||
            !Number.isFinite(Date.parse(item.validUntil))
        )
      )
        throw new Error();
      return Object.freeze({
        enabled: value.enabled,
        maximumBytes: value.maximumBytes,
        admissionMode: value.admissionMode ?? "exact_original",
        originals: Object.freeze(originals)
      });
    } catch {
      throw new LargeDocumentUploadError("large_upload_unavailable", 503);
    }
  };
  return Object.freeze({
    enabled,
    async capabilities(context, replayReady) {
      let maximumPdfBytes = standardPdfUploadBytes;
      if (enabled && replayReady && context.permissions.includes("document:upload")) {
        const current = await policy(context);
        if (
          current.enabled &&
          (current.admissionMode === "authorized_member" ||
            current.originals.some((item) => Date.parse(item.validUntil) > now()))
        )
          maximumPdfBytes = current.maximumBytes;
      }
      return {
        version: 1,
        scope: { userId: context.userId, condominiumId: context.condominiumId },
        maximumPdfBytes,
        maximumImageBytes: standardImageUploadBytes,
        maximumDocxBytes: standardDocxUploadBytes,
        expiresAt: new Date(now() + uploadCapabilitiesTtlMs).toISOString(),
        largePdf:
          maximumPdfBytes > standardPdfUploadBytes
            ? {
                status: "available",
                transport: "binary-stream",
                timeoutMs: largePdfUploadTimeoutMs,
                maximumActiveUploads: 1
              }
            : { status: "disabled" }
      };
    },
    async begin(context, input, current, beforePersistence, replayReady) {
      input = Object.freeze({ ...input });
      if (!context.permissions.includes("document:upload"))
        throw new LargeDocumentUploadError("large_upload_not_authorized", 403);
      if (!enabled || !replayReady)
        throw new LargeDocumentUploadError("large_upload_disabled", 413);
      if (
        !Number.isSafeInteger(input.expectedBytes) ||
        input.expectedBytes < 1 ||
        input.expectedBytes > maximumLargePdfUploadBytes
      )
        throw new LargeDocumentUploadError("large_upload_disabled", 413);
      const large =
        input.mediaType === "application/pdf" && input.expectedBytes > standardPdfUploadBytes;
      if (large && (!enabled || !replayReady))
        throw new LargeDocumentUploadError("large_upload_disabled", 413);
      if (input.mediaType !== "application/pdf" && input.expectedBytes > standardImageUploadBytes)
        throw new LargeDocumentUploadError("large_upload_disabled", 413);
      if (
        large &&
        (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(
          input.requestId ?? ""
        ) ||
          !input.chatId)
      )
        throw new LargeDocumentUploadError("large_upload_invalid", 400);
      if (activeUpload !== undefined) throw new LargeDocumentUploadError("large_upload_busy", 503);
      const resident = rss();
      if (
        !Number.isFinite(resident) ||
        resident < 0 ||
        resident + input.expectedBytes * 4 + maximumOriginalBlockBytes * 2 >
          options.maximumResidentBytes!
      )
        throw new LargeDocumentUploadError("large_upload_memory", 503);
      const token = Symbol();
      activeUpload = token;
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), timeoutMs);
      timer.unref();
      let ownDirectory: string | undefined, reference: PrivatePdfReference | undefined;
      let storage: ReturnType<typeof createBoundedLocalPdfStorage> | undefined;
      let cleanup: Promise<void> | undefined;
      const check = () => {
        if (abort.signal.aborted) throw new LargeDocumentUploadError("large_upload_timeout", 408);
        if (activeUpload !== token || cleanup)
          throw new LargeDocumentUploadError("large_upload_not_authorized", 403);
      };
      const authorize = async (reader = current) => {
        check();
        let latest: AuthorizedCondominiumContext;
        try {
          latest = await reader();
        } catch (error) {
          if (error instanceof LargeDocumentUploadError) throw error;
          throw new LargeDocumentUploadError(
            error instanceof AccessDeniedError
              ? "large_upload_not_authorized"
              : "large_upload_unavailable",
            error instanceof AccessDeniedError ? 403 : 503
          );
        }
        check();
        if (!same(context, latest))
          throw new LargeDocumentUploadError("large_upload_not_authorized", 403);
        return latest;
      };
      const allowed = async (sha?: string) => {
        check();
        const value = await policy(await authorize());
        check();
        await authorize();
        if (!value.enabled || value.maximumBytes < input.expectedBytes)
          throw new LargeDocumentUploadError("large_upload_disabled", 413);
        if (value.admissionMode === "authorized_member") return undefined;
        const candidates = value.originals.filter(
          (item) =>
            item.sizeBytes === input.expectedBytes &&
            Date.parse(item.validUntil) > now() &&
            (sha === undefined || item.contentSha256 === sha)
        );
        if (!candidates.length)
          throw new LargeDocumentUploadError("large_upload_not_authorized", 403);
        return candidates.map((item) => item.contentSha256);
      };
      const admission: LargeDocumentUploadAdmission = {
        large,
        expectedBytes: input.expectedBytes,
        signal: abort.signal,
        abort: () => abort.abort(),
        async stage(payload) {
          check();
          if (!large || reference) throw new LargeDocumentUploadError("large_upload_invalid", 400);
          const hashes = await allowed();
          check();
          await mkdir(root, { recursive: true, mode: 0o700 });
          check();
          if ((await readdir(root)).length)
            throw new LargeDocumentUploadError("large_upload_unavailable", 503);
          check();
          ownDirectory = await mkdtemp(join(root, "large-upload-"));
          check();
          storage = createBoundedLocalPdfStorage({
            enabled: true,
            allowUnlistedOriginals: hashes === undefined,
            rootDirectory: ownDirectory,
            authorize: async () => {
              await authorize();
              return true;
            }
          });
          const stop = () =>
            payload.destroy(new LargeDocumentUploadError("large_upload_timeout", 408));
          abort.signal.addEventListener("abort", stop, { once: true });
          try {
            reference = await storage.admit(context, {
              expectedBytes: input.expectedBytes,
              ...(hashes === undefined ? {} : { expectedSha256: hashes }),
              blocks: boundedBlocks(payload),
              signal: abort.signal
            });
            await allowed(reference.contentSha256);
            check();
            const body = Object.freeze({});
            stagedOwners.set(body, admission);
            return body;
          } catch (error) {
            if (abort.signal.aborted)
              throw new LargeDocumentUploadError("large_upload_timeout", 408);
            if (error instanceof LargeDocumentUploadError) throw error;
            const code = (error as { code?: unknown }).code;
            throw new LargeDocumentUploadError(
              code === "denied"
                ? "large_upload_not_authorized"
                : code === "integrity" || code === "invalid"
                  ? "large_upload_integrity"
                  : "large_upload_unavailable",
              code === "denied" ? 403 : code === "integrity" || code === "invalid" ? 422 : 503
            );
          } finally {
            abort.signal.removeEventListener("abort", stop);
          }
        },
        async materialize() {
          check();
          if (!reference || !storage)
            throw new LargeDocumentUploadError("large_upload_invalid", 400);
          let source: Awaited<ReturnType<typeof storage.open>> | undefined;
          try {
            source = await storage.open(context, reference);
            const bytes = Buffer.alloc(reference.byteLength);
            for (let offset = 0; offset < bytes.length; offset += maximumOriginalBlockBytes) {
              check();
              bytes.set(
                await source.readRange(
                  offset,
                  Math.min(bytes.length, offset + maximumOriginalBlockBytes)
                ),
                offset
              );
            }
            await admission.assert(
              context,
              createHash("sha256").update(bytes).digest("hex"),
              bytes.length
            );
            check();
            return bytes;
          } catch (error) {
            if (error instanceof LargeDocumentUploadError) throw error;
            const code = (error as { code?: unknown }).code;
            throw new LargeDocumentUploadError(
              code === "denied"
                ? "large_upload_not_authorized"
                : code === "integrity"
                  ? "large_upload_integrity"
                  : "large_upload_unavailable",
              code === "denied" ? 403 : code === "integrity" ? 422 : 503
            );
          } finally {
            await source?.close();
          }
        },
        async assert(latest, sha, bytes) {
          check();
          if (!same(context, latest))
            throw new LargeDocumentUploadError("large_upload_not_authorized", 403);
          if (!reference || reference.contentSha256 !== sha || bytes !== input.expectedBytes)
            throw new LargeDocumentUploadError("large_upload_integrity", 422);
          await authorize(beforePersistence);
          await allowed(sha);
          check();
        },
        finish() {
          if (cleanup) return cleanup;
          cleanup = (async () => {
            try {
              if (ownDirectory) {
                if (
                  dirname(ownDirectory) !== root ||
                  !basename(ownDirectory).startsWith("large-upload-") ||
                  dirname(await realpath(ownDirectory)) !== (await realpath(root))
                )
                  throw new Error();
                await rm(ownDirectory, { recursive: true, force: true });
              }
            } catch {
              throw new LargeDocumentUploadError("large_upload_unavailable", 503);
            } finally {
              clearTimeout(timer);
              if (activeUpload === token) activeUpload = undefined;
            }
          })();
          return cleanup;
        }
      };
      try {
        await authorize();
        if (large) await allowed();
        return Object.freeze(admission);
      } catch (error) {
        await admission.finish();
        throw error;
      }
    }
  });
}

export async function collectSmallPdfBody(
  payload: Readable,
  signal?: AbortSignal,
  expectedBytes?: number
): Promise<Buffer> {
  const buffers: Buffer[] = [];
  let total = 0;
  const stop = () => payload.destroy(new LargeDocumentUploadError("large_upload_timeout", 408));
  signal?.addEventListener("abort", stop, { once: true });
  try {
    for await (const raw of payload) {
      signal?.throwIfAborted();
      if (!(raw instanceof Uint8Array) || total + raw.length > standardPdfUploadBytes)
        throw new LargeDocumentUploadError("large_upload_disabled", 413);
      if (expectedBytes !== undefined && total + raw.length > expectedBytes)
        throw new LargeDocumentUploadError("large_upload_integrity", 422);
      buffers.push(Buffer.from(raw));
      total += raw.length;
    }
    signal?.throwIfAborted();
    if (expectedBytes !== undefined && total !== expectedBytes)
      throw new LargeDocumentUploadError("large_upload_integrity", 422);
    return Buffer.concat(buffers, total);
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}
