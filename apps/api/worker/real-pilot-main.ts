import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readRealPilotFile } from "../security/real-pilot-configuration.js";
import { startContinuousWorkerFromEnvironment } from "./worker.js";

export async function startRealPilotWorker(
  args: readonly string[],
  signal: AbortSignal,
  environment: NodeJS.ProcessEnv = process.env
) {
  if (args.length !== 1 || !args[0]?.startsWith("--configuration="))
    throw new Error("Escolha um único arquivo privado completo de configuração.");
  const prepared = readRealPilotFile(args[0].slice("--configuration=".length), environment);
  return startContinuousWorkerFromEnvironment(
    signal,
    prepared.environment,
    undefined,
    prepared.configuration
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    await startRealPilotWorker(process.argv.slice(2), controller.signal);
  } catch {
    console.error(JSON.stringify({ code: "real_pilot_worker_start_denied" }));
    process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
}
