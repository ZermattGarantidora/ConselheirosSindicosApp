import { readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { prepareBackupExecution } from "../apps/api/operations/backup-execution.js";

/** Reads only the explicit preparation file; never loads env, connects or starts the cycle. */
export async function runBackupPreparation(args: readonly string[]) {
  if (args.length !== 1 || !args[0]!.startsWith("--preparation="))
    throw Error("Informe somente --preparation com o caminho absoluto do JSON de preparação.");
  const file = args[0]!.slice("--preparation=".length);
  if (!isAbsolute(file) || !file.endsWith(".json"))
    throw Error("Use o caminho absoluto do JSON de preparação.");
  return prepareBackupExecution(JSON.parse(await readFile(file, "utf8")));
}
export async function backupPreparationResult(args: readonly string[]) {
  try {
    return { exitCode: 0, report: await runBackupPreparation(args) };
  } catch {
    return {
      exitCode: 1,
      report: { code: "backup_preparation_invalid", activationAuthorized: false }
    };
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = await backupPreparationResult(process.argv.slice(2));
  console.log(JSON.stringify(result.report, null, 2));
  process.exitCode = result.exitCode;
}
