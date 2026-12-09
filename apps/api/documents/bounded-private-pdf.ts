import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

import type { AuthorizedCondominiumContext } from "../identity/authorized-condominium-context.js";

export const maximumOriginalBlockBytes = 1024 * 1024;
export const maximumBoundedPdfBytes = 160 * 1024 * 1024;

export type PrivatePdfReference = Readonly<{
  objectId: string;
  condominiumId: string;
  uploadedByUserId: string;
  byteLength: number;
  contentSha256: string;
}>;

export interface PrivatePdfRangeSource {
  readonly byteLength: number;
  readonly contentSha256: string;
  readRange(begin: number, end: number): Promise<Uint8Array>;
  close(): Promise<void>;
}

export class BoundedPdfError extends Error {
  constructor(public readonly code: "denied" | "busy" | "invalid" | "integrity" | "unavailable") {
    super("O original privado não foi admitido ou não está disponível.");
    this.name = "BoundedPdfError";
  }
}

type Authorize = (
  context: AuthorizedCondominiumContext,
  action: "upload" | "read"
) => Promise<boolean>;

/** Adaptador local para preparação. Não registrar no destino efêmero nem tratá-lo como RLS. */
export function createBoundedLocalPdfStorage(
  options: Readonly<{
    rootDirectory: string;
    enabled?: boolean;
    authorize?: Authorize;
    allowUnlistedOriginals?: boolean;
  }>
) {
  const root = resolve(options.rootDirectory);
  const authorize: Authorize = options.authorize ?? (async () => false);
  let activeUpload = false;

  async function permit(context: AuthorizedCondominiumContext, action: "upload" | "read") {
    let allowed = false;
    try {
      allowed = await authorize(context, action);
    } catch {
      /* Nega sem propagar detalhes privados. */
    }
    if (
      options.enabled !== true ||
      !context.permissions.includes(action === "upload" ? "document:upload" : "document:read") ||
      !allowed
    )
      throw new BoundedPdfError("denied");
  }

  function objectDirectory(context: AuthorizedCondominiumContext, objectId: string): string {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(objectId))
      throw new BoundedPdfError("invalid");
    const tenant = createHash("sha256").update(context.condominiumId).digest("hex");
    const directory = resolve(join(root, tenant, objectId));
    if (!directory.startsWith(root + sep)) throw new BoundedPdfError("invalid");
    return directory;
  }

  return Object.freeze({
    async admit(
      context: AuthorizedCondominiumContext,
      input: Readonly<{
        expectedBytes: number;
        expectedSha256?: string | readonly string[];
        blocks: AsyncIterable<Uint8Array>;
        signal?: AbortSignal;
      }>
    ): Promise<PrivatePdfReference> {
      if (activeUpload) throw new BoundedPdfError("busy");
      activeUpload = true;
      const expectedBytes = input.expectedBytes;
      const unlisted =
        input.expectedSha256 === undefined && options.allowUnlistedOriginals === true;
      const expectedHashes =
        typeof input.expectedSha256 === "string"
          ? [input.expectedSha256]
          : Array.isArray(input.expectedSha256)
            ? [...input.expectedSha256]
            : [];
      let directory: string | undefined;
      let file: Awaited<ReturnType<typeof open>> | undefined;
      let published = false;
      try {
        await permit(context, "upload");
        if (
          !Number.isSafeInteger(expectedBytes) ||
          expectedBytes < 5 ||
          expectedBytes > maximumBoundedPdfBytes ||
          (!unlisted && expectedHashes.length < 1) ||
          expectedHashes.length > 32 ||
          !expectedHashes.every((hash) => typeof hash === "string" && /^[0-9a-f]{64}$/u.test(hash))
        )
          throw new BoundedPdfError("invalid");
        input.signal?.throwIfAborted();
        const objectId = randomUUID();
        const allocatedDirectory = objectDirectory(context, objectId);
        await mkdir(resolve(allocatedDirectory, ".."), { recursive: true, mode: 0o700 });
        await mkdir(allocatedDirectory, { mode: 0o700 });
        directory = allocatedDirectory;
        file = await open(join(directory, "pending"), "wx", 0o600);
        const hash = createHash("sha256");
        const blockHashes: string[] = [];
        let blockHash = createHash("sha256");
        let blockBytes = 0;
        const signature = Buffer.alloc(5);
        let signatureBytes = 0;
        let total = 0;
        for await (const block of input.blocks) {
          input.signal?.throwIfAborted();
          await permit(context, "upload");
          if (
            !(block instanceof Uint8Array) ||
            block.byteLength === 0 ||
            block.byteLength > maximumOriginalBlockBytes ||
            total + block.byteLength > expectedBytes
          )
            throw new BoundedPdfError("invalid");
          // Uma cópia limitada estabiliza bytes durante o await da escrita.
          const stable = Buffer.from(block);
          const count = Math.min(5 - signatureBytes, stable.length);
          stable.copy(signature, signatureBytes, 0, count);
          signatureBytes += count;
          hash.update(stable);
          for (let offset = 0; offset < stable.length;) {
            const end = Math.min(stable.length, offset + maximumOriginalBlockBytes - blockBytes);
            blockHash.update(stable.subarray(offset, end));
            blockBytes += end - offset;
            offset = end;
            if (blockBytes === maximumOriginalBlockBytes) {
              blockHashes.push(blockHash.digest("hex"));
              blockHash = createHash("sha256");
              blockBytes = 0;
            }
          }
          await file.writeFile(stable);
          total += stable.length;
        }
        const contentSha256 = hash.digest("hex");
        if (blockBytes > 0) blockHashes.push(blockHash.digest("hex"));
        if (
          total !== expectedBytes ||
          (!unlisted && !expectedHashes.includes(contentSha256)) ||
          signature.toString("ascii") !== "%PDF-"
        )
          throw new BoundedPdfError("integrity");
        input.signal?.throwIfAborted();
        await permit(context, "upload");
        input.signal?.throwIfAborted();
        await file.sync();
        input.signal?.throwIfAborted();
        await file.close();
        file = undefined;
        input.signal?.throwIfAborted();
        const reference = Object.freeze({
          objectId,
          condominiumId: context.condominiumId,
          uploadedByUserId: context.userId,
          byteLength: total,
          contentSha256
        });
        await rename(join(directory, "pending"), join(directory, "original.pdf"));
        input.signal?.throwIfAborted();
        await writeFile(
          join(directory, "reference.json"),
          JSON.stringify({ reference, blockHashes }),
          {
            flag: "wx",
            mode: 0o600
          }
        );
        input.signal?.throwIfAborted();
        await permit(context, "upload");
        input.signal?.throwIfAborted();
        published = true;
        return reference;
      } catch (error) {
        let cleanupFailed = false;
        try {
          await file?.close();
        } catch {
          cleanupFailed = true;
        }
        try {
          // directory foi gerado e validado contra root; nunca é parâmetro de cliente.
          if (!published && directory) await rm(directory, { recursive: true, force: true });
        } catch {
          cleanupFailed = true;
        }
        throw !cleanupFailed && error instanceof BoundedPdfError
          ? error
          : new BoundedPdfError("unavailable");
      } finally {
        activeUpload = false;
      }
    },

    async open(
      context: AuthorizedCondominiumContext,
      reference: PrivatePdfReference
    ): Promise<PrivatePdfRangeSource> {
      await permit(context, "read");
      if (reference.condominiumId !== context.condominiumId) throw new BoundedPdfError("denied");
      const directory = objectDirectory(context, reference.objectId);
      let file: Awaited<ReturnType<typeof open>> | undefined;
      try {
        const manifestPath = join(directory, "reference.json");
        if ((await stat(manifestPath)).size > 16384) throw new BoundedPdfError("integrity");
        const persisted: { reference?: unknown; blockHashes?: unknown } = JSON.parse(
          await readFile(manifestPath, "utf8")
        );
        if (
          !persisted ||
          JSON.stringify(persisted.reference) !== JSON.stringify(reference) ||
          !Array.isArray(persisted.blockHashes) ||
          persisted.blockHashes.length !==
            Math.ceil(reference.byteLength / maximumOriginalBlockBytes) ||
          !persisted.blockHashes.every(
            (value: unknown) => typeof value === "string" && /^[0-9a-f]{64}$/u.test(value)
          )
        )
          throw new BoundedPdfError("integrity");
        const blockHashes: readonly string[] = Object.freeze([
          ...persisted.blockHashes
        ] as string[]);
        file = await open(join(directory, "original.pdf"), "r");
        const opened = file;
        const info = await opened.stat();
        if (!info.isFile() || info.size !== reference.byteLength)
          throw new BoundedPdfError("integrity");
        const hash = createHash("sha256");
        for (let offset = 0; offset < reference.byteLength; offset += maximumOriginalBlockBytes) {
          await permit(context, "read");
          const block = Buffer.alloc(
            Math.min(maximumOriginalBlockBytes, reference.byteLength - offset)
          );
          const { bytesRead } = await opened.read(block, 0, block.length, offset);
          if (bytesRead !== block.length) throw new BoundedPdfError("integrity");
          hash.update(block);
        }
        if (hash.digest("hex") !== reference.contentSha256) throw new BoundedPdfError("integrity");
        await permit(context, "read");
        let closed = false;
        // Serializa operações inclusive close; não mantém buffers aguardando a fila.
        let pending = Promise.resolve();
        const serialize = <T>(operation: () => Promise<T>): Promise<T> => {
          const result = pending.then(operation);
          pending = result.then(
            () => undefined,
            () => undefined
          );
          return result;
        };
        return Object.freeze({
          byteLength: reference.byteLength,
          contentSha256: reference.contentSha256,
          readRange(begin: number, end: number) {
            return serialize(async () => {
              await permit(context, "read");
              if (
                closed ||
                !Number.isSafeInteger(begin) ||
                !Number.isSafeInteger(end) ||
                begin < 0 ||
                end <= begin ||
                end > reference.byteLength ||
                end - begin > maximumOriginalBlockBytes
              )
                throw new BoundedPdfError("invalid");
              const result = new Uint8Array(end - begin);
              if ((await opened.stat()).size !== reference.byteLength)
                throw new BoundedPdfError("integrity");
              for (
                let index = Math.floor(begin / maximumOriginalBlockBytes);
                index <= Math.floor((end - 1) / maximumOriginalBlockBytes);
                index++
              ) {
                const offset = index * maximumOriginalBlockBytes;
                const block = new Uint8Array(
                  Math.min(maximumOriginalBlockBytes, reference.byteLength - offset)
                );
                let bytesRead: number;
                try {
                  ({ bytesRead } = await opened.read(block, 0, block.length, offset));
                } catch {
                  throw new BoundedPdfError("unavailable");
                }
                if (
                  bytesRead !== block.length ||
                  createHash("sha256").update(block).digest("hex") !== blockHashes[index]
                )
                  throw new BoundedPdfError("integrity");
                const copyBegin = Math.max(begin, offset),
                  copyEnd = Math.min(end, offset + block.length);
                result.set(block.subarray(copyBegin - offset, copyEnd - offset), copyBegin - begin);
              }
              await permit(context, "read");
              return result;
            });
          },
          close() {
            return serialize(async () => {
              if (!closed) {
                closed = true;
                await opened.close();
              }
            });
          }
        });
      } catch (error) {
        await file?.close();
        throw error instanceof BoundedPdfError ? error : new BoundedPdfError("unavailable");
      }
    }
  });
}
