import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readRealPilotFile } from "../security/real-pilot-configuration.js";
import { startServer } from "./server.js";
import { registerServerShutdown } from "./server-shutdown.js";

/** Separate operational entry; importing it never reads configuration or starts a service. */
export async function startRealPilotApi(
  args: readonly string[],
  environment: NodeJS.ProcessEnv = process.env
) {
  if (args.length !== 1 || !args[0]?.startsWith("--configuration="))
    throw new Error("Escolha um único arquivo privado completo de configuração.");
  const prepared = readRealPilotFile(args[0].slice("--configuration=".length), environment);
  const app = await startServer(3000, prepared.environment, { realPilot: prepared.configuration });
  registerServerShutdown(() => app.close());
  return app;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await startRealPilotApi(process.argv.slice(2));
  } catch {
    console.error(JSON.stringify({ code: "real_pilot_start_denied" }));
    process.exitCode = 1;
  }
}
