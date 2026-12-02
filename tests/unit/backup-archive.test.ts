import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type * as FileSystemPromises from "node:fs/promises";
vi.mock("node:fs/promises", async (original) => {
  const actual = await original<typeof FileSystemPromises>();
  return { ...actual, unlink: vi.fn(actual.unlink) };
});
import {
  backupFileSha256,
  createBackupRecoveryKeys,
  decryptBackupFile,
  encryptBackupFile
} from "../../apps/api/operations/backup-archive.js";
import { runPilotBackupArchive } from "../../scripts/pilot-backup-archive.js";
const passphrase = "SENHA FICTÍCIA EXCLUSIVA DO TESTE";
let keys: Awaited<ReturnType<typeof createBackupRecoveryKeys>>;
const directories: string[] = [];
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
beforeAll(async () => {
  keys = await createBackupRecoveryKeys(passphrase);
}, 20000);
afterEach(async () => {
  for (const d of directories.splice(0)) {
    expect(dirname(resolve(d))).toBe(resolve(tmpdir()));
    expect(basename(d)).toMatch(/^alvitra-cipher-synthetic-/u);
    await rm(d, { recursive: true, force: true });
  }
});
async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "alvitra-cipher-synthetic-"));
  directories.push(directory);
  const input = join(directory, "app.dump"),
    output = join(directory, "backup.enc"),
    restored = join(directory, "restored.dump");
  const bytes = Buffer.alloc(128 * 1024);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  await writeFile(input, bytes);
  const options = {
    input,
    output,
    publicKeyPem: keys.publicKey,
    sourceRef: "synthetic-local",
    snapshotAt: "2026-12-02T12:00:00.000Z"
  };
  return { directory, input, output, restored, bytes, options };
}
it("AC-7013: cifra e recupera bytes/hash, com nova chave/nonce por arquivo", async () => {
  const f = await fixture();
  const receipt = await encryptBackupFile(f.options);
  const encrypted = await readFile(f.output);
  expect(encrypted.includes(f.bytes.subarray(0, 100))).toBe(false);
  expect(receipt.dumpSha256).toBe(sha(f.bytes));
  expect(receipt.archiveSha256).toBe(sha(encrypted));
  expect(receipt.archiveBytes).toBe(encrypted.length);
  expect(keys.privateKey).toContain("ENCRYPTED PRIVATE KEY");
  await decryptBackupFile({
    input: f.output,
    output: f.restored,
    privateKeyPem: keys.privateKey,
    passphrase,
    expectedArchiveSha256: receipt.archiveSha256
  });
  expect(await readFile(f.restored)).toEqual(f.bytes);
  const next = await encryptBackupFile({ ...f.options, output: join(f.directory, "second.enc") });
  expect(next.archiveSha256).not.toBe(receipt.archiveSha256);
  expect(next.backupId).not.toBe(receipt.backupId);
});
it("AC-7013: arquivo maior é processado por fluxos e o limite é explícito", async () => {
  const f = await fixture(),
    bytes = Buffer.alloc(8 * 1024 * 1024, 42);
  await writeFile(f.input, bytes);
  const receipt = await encryptBackupFile({ ...f.options, maximumBytes: bytes.length });
  await decryptBackupFile({
    input: f.output,
    output: f.restored,
    privateKeyPem: keys.privateKey,
    passphrase,
    expectedArchiveSha256: receipt.archiveSha256,
    maximumBytes: bytes.length
  });
  expect(await backupFileSha256(f.restored)).toBe(sha(bytes));
  await expect(backupFileSha256(f.input, 1)).rejects.toThrow();
});
it.each([
  "relative",
  "same",
  "empty",
  "directory",
  "limit",
  "date",
  "source",
  "key",
  "negative-limit"
])("AC-7014: entrada %s não cria cópia", async (kind) => {
  const f = await fixture();
  const options = { ...f.options };
  if (kind === "relative") options.input = "relative.dump";
  if (kind === "same") options.output = f.input;
  if (kind === "empty") await writeFile(f.input, "");
  if (kind === "directory") options.input = f.directory;
  if (kind === "limit") Object.assign(options, { maximumBytes: 1 });
  if (kind === "negative-limit") Object.assign(options, { maximumBytes: 0 });
  if (kind === "date") options.snapshotAt = "invalid";
  if (kind === "source") options.sourceRef = "../other";
  if (kind === "key") options.publicKeyPem = "invalid";
  await expect(encryptBackupFile(options)).rejects.toThrow();
  expect(await readdir(f.directory)).toEqual(["app.dump"]);
});
it("AC-7014: chave fraca e passphrases inválidas são recusadas", async () => {
  await expect(createBackupRecoveryKeys("short")).rejects.toThrow();
  await expect(createBackupRecoveryKeys("x".repeat(1025))).rejects.toThrow();
  const f = await fixture(),
    weak = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" }
    });
  await expect(encryptBackupFile({ ...f.options, publicKeyPem: weak.publicKey })).rejects.toThrow();
});
it("AC-7014: saída cifrada existente é preservada", async () => {
  const f = await fixture();
  await writeFile(f.output, "existing");
  await expect(encryptBackupFile(f.options)).rejects.toThrow();
  expect((await readFile(f.output)).toString()).toBe("existing");
  expect(await readFile(f.input)).toEqual(f.bytes);
});
it.each([
  "tag",
  "content",
  "digest",
  "password",
  "private-key",
  "truncated",
  "magic",
  "size",
  "json",
  "nonce",
  "header-version",
  "header-extra",
  "header-source",
  "header-date",
  "header-digest",
  "header-wrapped",
  "header-count",
  "header-key"
])("AC-7014: %s falha antes de publicar texto decifrado", async (kind) => {
  const f = await fixture(),
    receipt = await encryptBackupFile(f.options);
  let bytes = await readFile(f.output),
    expected = receipt.archiveSha256,
    password = passphrase,
    privateKey = keys.privateKey;
  const magicLength = Buffer.byteLength("ALVITRABK1\n"),
    offset = magicLength + 4;
  if (kind === "tag") bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 1;
  if (kind === "content") bytes[bytes.length - 100] = bytes[bytes.length - 100]! ^ 1;
  if (kind === "digest") expected = "0".repeat(64);
  if (kind === "password") password = "wrong";
  if (kind === "private-key") privateKey = "invalid";
  if (kind === "truncated") bytes = bytes.subarray(0, 10);
  if (kind === "magic") bytes[0] = 0;
  if (kind === "size") bytes.writeUInt32BE(13000, magicLength);
  if (kind === "json") bytes[offset] = 0;
  if (kind.startsWith("header-") || kind === "nonce") {
    const length = bytes.readUInt32BE(magicLength),
      header = JSON.parse(bytes.subarray(offset, offset + length).toString());
    if (kind === "nonce") header.nonce = "bad";
    if (kind === "header-version") header.version = 2;
    if (kind === "header-extra") header.extra = true;
    if (kind === "header-source") header.sourceRef = "../bad";
    if (kind === "header-date") header.snapshotAt = "invalid";
    if (kind === "header-digest") header.dumpSha256 = "bad";
    if (kind === "header-wrapped") header.wrappedKey = "%%%";
    if (kind === "header-count") header.dumpBytes = -1;
    if (kind === "header-key") header.publicKeySha256 = "0".repeat(64);
    const encoded = Buffer.from(JSON.stringify(header)),
      prefix = Buffer.alloc(offset);
    bytes.copy(prefix, 0, 0, magicLength);
    prefix.writeUInt32BE(encoded.length, magicLength);
    bytes = Buffer.concat([prefix, encoded, bytes.subarray(offset + length)]);
  }
  if (kind !== "digest") expected = sha(bytes);
  await writeFile(f.output, bytes);
  await expect(
    decryptBackupFile({
      input: f.output,
      output: f.restored,
      privateKeyPem: privateKey,
      passphrase: password,
      expectedArchiveSha256: expected
    })
  ).rejects.toThrow();
  expect((await readdir(f.directory)).sort()).toEqual(["app.dump", "backup.enc"]);
});
it("AC-7014: saída recuperada existente é preservada e temporário é removido", async () => {
  const f = await fixture(),
    receipt = await encryptBackupFile(f.options);
  await writeFile(f.restored, "existing");
  await expect(
    decryptBackupFile({
      input: f.output,
      output: f.restored,
      privateKeyPem: keys.privateKey,
      passphrase,
      expectedArchiveSha256: receipt.archiveSha256
    })
  ).rejects.toThrow();
  expect((await readFile(f.restored)).toString()).toBe("existing");
  expect((await readdir(f.directory)).some((p) => p.startsWith(".alvitra-decrypt-"))).toBe(false);
});
it("AC-7016: CLI explícito cifra/recupera somente arquivos do ensaio, sem ativação", async () => {
  const f = await fixture(),
    pub = join(f.directory, "public.pem"),
    priv = join(f.directory, "private.pem"),
    password = join(f.directory, "passphrase.txt"),
    receipt = join(f.directory, "receipt.json");
  await writeFile(pub, keys.publicKey);
  await writeFile(priv, keys.privateKey, { mode: 0o600 });
  await writeFile(password, passphrase + "\n", { mode: 0o600 });
  expect(
    await runPilotBackupArchive([
      "encrypt",
      `--input=${f.input}`,
      `--output=${f.output}`,
      `--public-key=${pub}`,
      "--snapshot-at=2026-12-02T12:00:00.000Z",
      `--receipt=${receipt}`,
      "--confirm-synthetic-local"
    ])
  ).toMatchObject({ activationAuthorized: false, code: "synthetic_backup_encrypted" });
  expect(
    await runPilotBackupArchive([
      "decrypt",
      `--input=${f.output}`,
      `--output=${f.restored}`,
      `--private-key=${priv}`,
      `--passphrase-file=${password}`,
      `--receipt=${receipt}`,
      "--confirm-synthetic-local"
    ])
  ).toMatchObject({ activationAuthorized: false, code: "synthetic_backup_decrypted" });
  expect(await readFile(f.restored)).toEqual(f.bytes);
});
it("AC-7016: CLI recusa falta de confirmação, parâmetros inválidos e colisão antes de efeitos", async () => {
  const f = await fixture();
  for (const args of [
    [],
    ["encrypt"],
    ["activate", "--confirm-synthetic-local"],
    ["encrypt", "--confirm-synthetic-local", "--input=relative"],
    ["encrypt", "--confirm-synthetic-local", "--unexpected=bad"],
    ["encrypt", "--confirm-synthetic-local", "--input=x", "--input=y"]
  ])
    await expect(runPilotBackupArchive(args)).rejects.toThrow();
  await expect(
    runPilotBackupArchive([
      "encrypt",
      `--input=${f.input}`,
      `--output=${f.output}`,
      `--public-key=${join(f.directory, "public.pem")}`,
      "--snapshot-at=2026-12-02T12:00:00.000Z",
      `--receipt=${f.input}`,
      "--confirm-synthetic-local"
    ])
  ).rejects.toThrow("distintas");
  expect(await readdir(f.directory)).toEqual(["app.dump"]);
});
it("AC-7014: falha na limpeza do temporário impede sinalizar recuperação concluída", async () => {
  const f = await fixture(),
    receipt = await encryptBackupFile(f.options);
  vi.mocked(unlink).mockRejectedValueOnce(new Error("synthetic cleanup failure"));
  await expect(
    decryptBackupFile({
      input: f.output,
      output: f.restored,
      privateKeyPem: keys.privateKey,
      passphrase,
      expectedArchiveSha256: receipt.archiveSha256
    })
  ).rejects.toThrow();
});
