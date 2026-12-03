import { Pool } from "pg";
import {
  accessCodeInspectionUsers,
  inspectExistingAccessCodes
} from "../dist/api/identity/access-code-inspection.js";
import { persistentDatabaseConfiguration } from "../dist/api/security/persistent-database.js";

const args = process.argv.slice(2).filter((arg) => arg !== "--");
let pool;
let client;
try {
  if (args.length === 1 && args[0] === "--help") {
    console.log(
      "npm run access:show — consulta as contas do manifesto sintético.\n" +
        "npm run access:show -- --user-id <UUID> — consulta uma conta existente.\n" +
        "Execute no Shell do servidor. Não cria contas, troca códigos ou encerra sessões."
    );
  } else {
    const userIds = accessCodeInspectionUsers(args, process.env);
    const secret = process.env.ACCESS_CODE_SECRET ?? "";
    if (!/^[a-f0-9]{64}$/iu.test(secret)) throw new Error();
    pool = new Pool({
      ...persistentDatabaseConfiguration(
        process.env.DATABASE_URL ?? "",
        process.env.DATABASE_SSL_CA
      ),
      connectionTimeoutMillis: 5000,
      max: 1
    });
    client = await pool.connect();
    const codes = await inspectExistingAccessCodes(client, secret, userIds);
    console.log("Códigos existentes — entregue cada código somente ao titular da conta:");
    for (const { userId, code } of codes)
      console.log(`${userId}: ${code ?? "Sem código existente ou conta indisponível"}`);
  }
} catch {
  // Do not echo database URLs, credentials, SQL errors, or policy contents.
  console.error(
    "Não foi possível consultar os códigos. Execute no Shell do servidor com o segredo e o banco corretos. " +
      "Fora do ambiente sintético, informe --user-id <UUID>. Nenhuma conta foi alterada."
  );
  process.exitCode = 1;
} finally {
  client?.release();
  await pool?.end();
}
