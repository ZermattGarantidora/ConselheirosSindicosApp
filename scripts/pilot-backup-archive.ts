import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  backupFileSha256,
  decryptBackupFile,
  encryptBackupFile
} from "../apps/api/operations/backup-archive.js";
/** Explicit file-only exercise. No env loader, database, provider, upload or scheduler. */
export async function runPilotBackupArchive(args: readonly string[]) {
  const [action, ...flags] = args;
  const allowed =
    action === "encrypt"
      ? ["input", "output", "public-key", "snapshot-at", "receipt"]
      : action === "decrypt"
        ? ["input", "output", "private-key", "passphrase-file", "receipt"]
        : [];
  if (!allowed.length || flags.filter((v) => v === "--confirm-synthetic-local").length !== 1)
    throw Error("Confirme o ensaio sintético local de arquivos.");
  const values = new Map<string, string>();
  for (const flag of flags) {
    if (flag === "--confirm-synthetic-local") continue;
    const match = /^--([a-z-]+)=(.+)$/u.exec(flag);
    if (!match || !allowed.includes(match[1]!) || values.has(match[1]!))
      throw Error("Argumento inválido ou duplicado.");
    values.set(match[1]!, match[2]!);
  }
  if (allowed.some((k) => !values.has(k)))
    throw Error("Forneça todos os caminhos e metadados explícitos.");
  for (const [k, v] of values)
    if (k !== "snapshot-at" && !isAbsolute(v))
      throw Error("Use somente caminhos absolutos para arquivos próprios.");
  const value = (k: string) => values.get(k)!;
  const outputs = action === "encrypt" ? [value("output"), value("receipt")] : [value("output")];
  const inputs = allowed
    .filter(
      (k) => k !== "output" && k !== "snapshot-at" && (action === "decrypt" || k !== "receipt")
    )
    .map((k) => value(k));
  if (
    new Set(outputs.map((p) => resolve(p))).size !== outputs.length ||
    outputs.some((p) => inputs.some((i) => resolve(i) === resolve(p)))
  )
    throw Error("Entradas e saídas devem ser distintas.");
  if (action === "encrypt") {
    const receipt = await encryptBackupFile({
      input: value("input"),
      output: value("output"),
      publicKeyPem: await readFile(value("public-key"), "utf8"),
      sourceRef: "synthetic-local",
      snapshotAt: value("snapshot-at")
    });
    await writeFile(
      value("receipt"),
      JSON.stringify({ purpose: "synthetic-local-encrypted-backup", ...receipt }, null, 2) + "\n",
      { flag: "wx", mode: 0o600, flush: true }
    );
    return {
      code: "synthetic_backup_encrypted",
      activationAuthorized: false,
      dumpSha256: receipt.dumpSha256,
      archiveSha256: receipt.archiveSha256
    };
  }
  const receipt = JSON.parse(await readFile(value("receipt"), "utf8")) as {
    purpose?: string;
    archiveSha256?: string;
    dumpSha256?: string;
    sourceRef?: string;
  };
  if (
    receipt.purpose !== "synthetic-local-encrypted-backup" ||
    receipt.sourceRef !== "synthetic-local" ||
    !/^[a-f0-9]{64}$/u.test(receipt.archiveSha256 ?? "") ||
    !/^[a-f0-9]{64}$/u.test(receipt.dumpSha256 ?? "")
  )
    throw Error("Recibo sintético inválido.");
  const passphrase = (await readFile(value("passphrase-file"), "utf8")).replace(/\r?\n$/u, "");
  await decryptBackupFile({
    input: value("input"),
    output: value("output"),
    privateKeyPem: await readFile(value("private-key"), "utf8"),
    passphrase,
    expectedArchiveSha256: receipt.archiveSha256!
  });
  if ((await backupFileSha256(value("output"))) !== receipt.dumpSha256)
    throw Error("Recuperação divergente; mantenha o arquivo em quarentena.");
  return {
    code: "synthetic_backup_decrypted",
    activationAuthorized: false,
    dumpSha256: receipt.dumpSha256
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    console.log(JSON.stringify(await runPilotBackupArchive(process.argv.slice(2))));
  } catch {
    console.error(
      JSON.stringify({ code: "synthetic_backup_archive_failed", activationAuthorized: false })
    );
    process.exitCode = 1;
  }
}
