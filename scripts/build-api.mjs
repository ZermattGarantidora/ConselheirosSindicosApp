import { spawn } from "node:child_process";

async function run(binary, args) {
  await new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: "inherit", shell: false, windowsHide: true });
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0 ? resolve() : reject(new Error("API build failed."))
    );
  });
}

// Existing Render build commands already invoke build:api; no dashboard setting is required.
if (
  process.platform === "linux" &&
  process.env.RENDER === "true" &&
  ["web", "pserv"].includes(process.env.RENDER_SERVICE_TYPE ?? "")
) {
  await run("bash", ["scripts/install-document-preview.sh"]);
}
await run(process.execPath, ["node_modules/typescript/bin/tsc", "--project", "tsconfig.api.json"]);
