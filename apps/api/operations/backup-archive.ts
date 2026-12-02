import {
  constants,
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPair,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
  randomUUID
} from "node:crypto";
import { createReadStream } from "node:fs";
import {
  constants as fileConstants,
  copyFile,
  lstat,
  mkdtemp,
  open,
  rmdir,
  unlink
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { Readable, Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
const magic = Buffer.from("ALVITRABK1\n", "ascii");
const digest = /^[a-f0-9]{64}$/u;
const defaultMaximumBytes = 32 * 1024 * 1024 * 1024;
const fail = () =>
  new Error("Cópia cifrada inválida ou não concluída. Preserve a origem e confira a custódia.");
async function cleanup(operation: Promise<unknown> | undefined) {
  try {
    await operation;
    return true;
  } catch {
    return false;
  }
}
type Header = {
  version: 1;
  backupId: string;
  sourceRef: string;
  snapshotAt: string;
  dumpBytes: number;
  dumpSha256: string;
  publicKeySha256: string;
  wrappedKey: string;
  nonce: string;
};
export type EncryptedBackupReceipt = Readonly<{
  version: 1;
  backupId: string;
  sourceRef: string;
  snapshotAt: string;
  dumpSha256: string;
  archiveSha256: string;
  archiveBytes: number;
  publicKeySha256: string;
}>;
const fingerprint = (key: ReturnType<typeof createPublicKey>) =>
  createHash("sha256")
    .update(key.export({ type: "spki", format: "der" }))
    .digest("hex");
function rsaPublic(pem: string) {
  const key = createPublicKey(pem),
    bits = key.asymmetricKeyDetails?.modulusLength;
  if (key.asymmetricKeyType !== "rsa" || !bits || bits < 3072 || bits > 8192) throw fail();
  return key;
}
const date = (v: string) => Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
function paths(input: string, output: string, maximumBytes: number) {
  if (
    !isAbsolute(input) ||
    !isAbsolute(output) ||
    resolve(input) === resolve(output) ||
    !Number.isSafeInteger(maximumBytes) ||
    maximumBytes < 1 ||
    maximumBytes > defaultMaximumBytes
  )
    throw fail();
}
function tap(maximum: number, hash: ReturnType<typeof createHash>) {
  let bytes = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > maximum) return callback(fail());
      hash.update(chunk);
      callback(null, chunk);
    }
  });
}
function fileSink(file: Awaited<ReturnType<typeof open>>, start = 0) {
  let position = start;
  return new Writable({
    write(chunk: Buffer, _encoding, callback) {
      const write = async () => {
        let offset = 0;
        while (offset < chunk.length) {
          const result = await file.write(chunk, offset, chunk.length - offset, position + offset);
          if (!result.bytesWritten) throw fail();
          offset += result.bytesWritten;
        }
        position += chunk.length;
      };
      write().then(() => callback(), callback);
    }
  });
}
function fileRange(file: Awaited<ReturnType<typeof open>>, start: number, bytes: number) {
  return Readable.from(
    (async function* () {
      let position = start,
        remaining = bytes;
      while (remaining > 0) {
        const buffer = Buffer.alloc(Math.min(65536, remaining));
        const result = await file.read(buffer, 0, buffer.length, position);
        if (!result.bytesRead) throw fail();
        position += result.bytesRead;
        remaining -= result.bytesRead;
        yield buffer.subarray(0, result.bytesRead);
      }
    })()
  );
}
export async function backupFileSha256(
  file: string,
  maximumBytes = defaultMaximumBytes
): Promise<string> {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(file)) {
    bytes += (chunk as Buffer).length;
    if (bytes > maximumBytes) throw fail();
    hash.update(chunk as Buffer);
  }
  return hash.digest("hex");
}
/** Call explicitly in the recovery custodian's environment; never in a recurring job. */
export async function createBackupRecoveryKeys(passphrase: string) {
  if (passphrase.length < 16 || passphrase.length > 1024) throw fail();
  return promisify(generateKeyPair)("rsa", {
    modulusLength: 3072,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase }
  });
}
export async function encryptBackupFile(options: {
  input: string;
  output: string;
  publicKeyPem: string;
  sourceRef: string;
  snapshotAt: string;
  maximumBytes?: number;
}): Promise<EncryptedBackupReceipt> {
  const maximum = options.maximumBytes ?? defaultMaximumBytes;
  paths(options.input, options.output, maximum);
  let output: Awaited<ReturnType<typeof open>> | undefined;
  let created = false;
  const key = randomBytes(32);
  try {
    const input = await lstat(options.input);
    if (
      !input.isFile() ||
      input.isSymbolicLink() ||
      input.size < 1 ||
      input.size > maximum ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/u.test(options.sourceRef) ||
      !date(options.snapshotAt)
    )
      throw fail();
    const publicKey = rsaPublic(options.publicKeyPem),
      nonce = randomBytes(12);
    const header: Header = {
      version: 1,
      backupId: randomUUID(),
      sourceRef: options.sourceRef,
      snapshotAt: options.snapshotAt,
      dumpBytes: input.size,
      dumpSha256: await backupFileSha256(options.input, maximum),
      publicKeySha256: fingerprint(publicKey),
      wrappedKey: publicEncrypt(
        { key: publicKey, oaepHash: "sha256", padding: constants.RSA_PKCS1_OAEP_PADDING },
        key
      ).toString("base64"),
      nonce: nonce.toString("base64")
    };
    const json = Buffer.from(JSON.stringify(header));
    const size = Buffer.alloc(4);
    size.writeUInt32BE(json.length);
    const prefix = Buffer.concat([magic, size, json]);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(prefix);
    output = await open(options.output, "wx", 0o600);
    created = true;
    await output.write(prefix);
    const hash = createHash("sha256");
    await pipeline(
      createReadStream(options.input),
      tap(maximum, hash),
      cipher,
      fileSink(output, prefix.length)
    );
    if (hash.digest("hex") !== header.dumpSha256) throw fail();
    await output.write(cipher.getAuthTag(), 0, 16, prefix.length + input.size);
    await output.sync();
    await output.close();
    output = undefined;
    const archive = await lstat(options.output);
    if (archive.size !== prefix.length + input.size + 16) throw fail();
    return {
      version: 1,
      backupId: header.backupId,
      sourceRef: header.sourceRef,
      snapshotAt: header.snapshotAt,
      dumpSha256: header.dumpSha256,
      archiveSha256: await backupFileSha256(options.output, maximum + 16384),
      archiveBytes: archive.size,
      publicKeySha256: header.publicKeySha256
    };
  } catch {
    await cleanup(output?.close());
    if (created) await cleanup(unlink(options.output));
    throw fail();
  } finally {
    key.fill(0);
  }
}
function parseHeader(value: unknown, maximum: number): Header {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw fail();
  const v = value as Header;
  const keys = [
    "version",
    "backupId",
    "sourceRef",
    "snapshotAt",
    "dumpBytes",
    "dumpSha256",
    "publicKeySha256",
    "wrappedKey",
    "nonce"
  ];
  if (
    Object.keys(v).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(v, k)) ||
    v.version !== 1 ||
    !/^[a-f0-9-]{36}$/u.test(v.backupId) ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/u.test(v.sourceRef) ||
    !date(v.snapshotAt) ||
    !Number.isSafeInteger(v.dumpBytes) ||
    v.dumpBytes < 1 ||
    v.dumpBytes > maximum ||
    !digest.test(v.dumpSha256) ||
    !digest.test(v.publicKeySha256) ||
    typeof v.wrappedKey !== "string" ||
    v.wrappedKey.length > 1400 ||
    Buffer.from(v.wrappedKey, "base64").toString("base64") !== v.wrappedKey ||
    typeof v.nonce !== "string" ||
    Buffer.from(v.nonce, "base64").length !== 12 ||
    Buffer.from(v.nonce, "base64").toString("base64") !== v.nonce
  )
    throw fail();
  return v;
}
/** Final plaintext output is published only after tag AND trusted archive/dump hashes match. */
export async function decryptBackupFile(options: {
  input: string;
  output: string;
  privateKeyPem: string;
  passphrase: string;
  expectedArchiveSha256: string;
  maximumBytes?: number;
}): Promise<void> {
  const maximum = options.maximumBytes ?? defaultMaximumBytes;
  paths(options.input, options.output, maximum);
  let input: Awaited<ReturnType<typeof open>> | undefined;
  let temporary: string | undefined;
  let key: Buffer | undefined;
  let failed = false;
  try {
    if (!digest.test(options.expectedArchiveSha256)) throw fail();
    const file = await lstat(options.input);
    if (
      !file.isFile() ||
      file.isSymbolicLink() ||
      file.size > maximum + 16384 ||
      file.size < magic.length + 4 + 16
    )
      throw fail();
    input = await open(options.input, "r");
    const head = Buffer.alloc(magic.length + 4);
    await input.read(head, 0, head.length, 0);
    if (!head.subarray(0, magic.length).equals(magic)) throw fail();
    const length = head.readUInt32BE(magic.length);
    if (length < 1 || length > 12000 || head.length + length + 16 >= file.size) throw fail();
    const raw = Buffer.alloc(length);
    await input.read(raw, 0, length, head.length);
    const prefix = Buffer.concat([head, raw]);
    const header = parseHeader(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)),
      maximum
    );
    if (file.size !== prefix.length + header.dumpBytes + 16) throw fail();
    const privateKey = createPrivateKey({
      key: options.privateKeyPem,
      passphrase: options.passphrase
    });
    if (
      fingerprint(
        rsaPublic(createPublicKey(privateKey).export({ type: "spki", format: "pem" }).toString())
      ) !== header.publicKeySha256
    )
      throw fail();
    key = privateDecrypt(
      { key: privateKey, oaepHash: "sha256", padding: constants.RSA_PKCS1_OAEP_PADDING },
      Buffer.from(header.wrappedKey, "base64")
    );
    if (key.length !== 32) throw fail();
    const tag = Buffer.alloc(16);
    await input.read(tag, 0, 16, file.size - 16);
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(header.nonce, "base64"));
    decipher.setAAD(prefix);
    decipher.setAuthTag(tag);
    const parent = resolve(dirname(options.output));
    temporary = await mkdtemp(join(parent, ".alvitra-decrypt-"));
    const stage = join(temporary, "verified.dump"),
      output = await open(stage, "wx", 0o600);
    const archiveHash = createHash("sha256").update(prefix),
      dumpHash = createHash("sha256");
    try {
      await pipeline(
        fileRange(input, prefix.length, header.dumpBytes),
        tap(maximum, archiveHash),
        decipher,
        tap(maximum, dumpHash),
        fileSink(output)
      );
      await output.sync();
    } finally {
      await output.close();
    }
    if (
      archiveHash.update(tag).digest("hex") !== options.expectedArchiveSha256 ||
      dumpHash.digest("hex") !== header.dumpSha256
    )
      throw fail();
    await copyFile(stage, options.output, fileConstants.COPYFILE_EXCL);
  } catch {
    failed = true;
  } finally {
    key?.fill(0);
    let cleaned = await cleanup(input?.close());
    if (temporary) {
      if (
        dirname(resolve(temporary)) !== resolve(dirname(options.output)) ||
        !basename(temporary).startsWith(".alvitra-decrypt-")
      ) {
        failed = true;
      } else {
        cleaned = (await cleanup(unlink(join(temporary, "verified.dump")))) && cleaned;
        cleaned = (await cleanup(rmdir(temporary))) && cleaned;
      }
    }
    if (!cleaned) failed = true;
  }
  if (failed) throw fail();
}
