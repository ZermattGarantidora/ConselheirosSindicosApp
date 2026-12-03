import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath, URL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const environment = {};
for (const name of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"])
  if (process.env[name]) environment[name] = process.env[name];

// A guard failure remains observable even if the CLI catches the thrown error.
const networkGuard = `
import dns from "node:dns";
import { Socket } from "node:net";
let attempted = false;
const deny = () => {
  attempted = true;
  throw new Error("SYNTHETIC_CLI_NETWORK_BLOCKED");
};
Socket.prototype.connect = deny;
dns.lookup = deny;
dns.promises.lookup = deny;
process.on("exit", () => { if (attempted) process.exitCode = 72; });
`;
const preload = `data:text/javascript,${encodeURIComponent(networkGuard)}`;
const run = (args, extraEnvironment = {}) =>
  spawnSync(process.execPath, ["--import", preload, ...args], {
    cwd: root,
    env: { ...environment, ...extraEnvironment },
    encoding: "utf8",
    windowsHide: true,
    timeout: 15000
  });

const guard = run(["--eval", 'import("node:net").then(({ connect }) => connect(1, "127.0.0.1"))']);
assert.equal(guard.status, 72, "A guarda precisa bloquear conexões antes de qualquer tráfego.");
assert.match(guard.stderr, /SYNTHETIC_CLI_NETWORK_BLOCKED/u);

const cli = ["scripts/show-access-code.mjs"];
const help = run([...cli, "--help"]);
assert.equal(help.status, 0, "A ajuda exige os módulos compilados corretos.");
assert.match(help.stdout, /npm run access:show/u);
assert.match(help.stdout, /Não cria contas, troca códigos ou encerra sessões/u);
assert.equal(help.stderr, "");

const userId = "00000000-0000-4000-8000-000000000068";
const canary = "SYNTHETIC-ACCESS-CLI-ERROR-CANARY";
const cases = [
  { name: "sem configuração", args: [], env: {} },
  { name: "UUID sem segredo", args: ["--user-id", userId], env: {} },
  { name: "flag de mutação", args: ["--new"], env: {} },
  {
    name: "cofre de demonstração recusado",
    args: ["--user-id", userId],
    env: { DEMO_MODE: "true", DATABASE_URL: canary, ACCESS_CODE_SECRET: canary }
  }
];
for (const item of cases) {
  const result = run([...cli, ...item.args], item.env);
  assert.equal(result.status, 1, `${item.name}: deve recusar antes de conectar.`);
  assert.equal(result.stdout, "", `${item.name}: não pode imprimir códigos ou resultado parcial.`);
  assert.match(result.stderr, /Não foi possível consultar os códigos/u);
  assert.ok(!result.stderr.includes(canary), `${item.name}: não pode ecoar configuração.`);
  assert.ok(!/[A-F0-9]{4}(?:-[A-F0-9]{4}){7}/u.test(result.stderr));
}
console.log(
  "CLI compilada de consulta: ajuda e quatro negativas aprovadas; rede bloqueada e nenhuma credencial real."
);
