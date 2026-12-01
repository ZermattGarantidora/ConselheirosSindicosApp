import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { Client, Pool } from "pg";
import { defaultMigrationsDirectory, migrateDatabase } from "./database-migrations.js";
import { localRecoveryConnection, postgresRecoveryCommand } from "./pilot-recovery.js";
import { createDockerRecoveryRunner } from "./pilot-recovery-docker.js";
import { createPostgresHostedCallLedger } from "../apps/api/documents/postgres-hosted-call-ledger.js";
import { verifyHostedDocumentActivation } from "./verify-hosted-document-activation.js";
import {
  hostedCallResultHash,
  type HostedCallRecord
} from "../apps/api/documents/hosted-call-ledger.js";

let phase = "guards";
const runId = randomUUID().replaceAll("-", "");
const directory = resolve(".local/pilot-operations", runId);
const hash = (v: Buffer) => createHash("sha256").update(v).digest("hex");
try {
  assert.equal(process.argv.length, 2);
  assert.equal(process.env.PILOT_RECOVERY_CONFIRMATION, "synthetic-local-only");
  const adminUrl = new URL(process.env.PILOT_RECOVERY_ADMIN_URL ?? "");
  assert.equal(adminUrl.pathname, "/postgres");
  const source = new URL(adminUrl);
  source.pathname = `/alvitra_ops_source_${runId}`;
  localRecoveryConnection(source.toString(), "source", "synthetic-local-only");
  assert.equal(source.hostname, "127.0.0.1");
  assert.equal(decodeURIComponent(source.username), "postgres");
  const runner = await createDockerRecoveryRunner({
    containerName: process.env.PILOT_RECOVERY_DOCKER_CONTAINER ?? "",
    outputDirectory: resolve(".local/pilot-operations")
  });
  await runner(postgresRecoveryCommand("pg_dump", source, ["--version"]));
  await mkdir(directory, { recursive: true });
  const before = join(directory, "before-045");
  await mkdir(before);
  const migrationNames = (await readdir(defaultMigrationsDirectory))
    .filter((n) => /^\d{3}_.+\.sql$/u.test(n))
    .sort();
  const inputs = [];
  for (const name of migrationNames) {
    const bytes = await readFile(join(defaultMigrationsDirectory, name));
    inputs.push({ name, sha256: hash(bytes) });
    if (Number(name.slice(0, 3)) <= 44) await writeFile(join(before, name), bytes, { flag: "wx" });
  }
  const admin = new Client({
    connectionString: adminUrl.toString(),
    connectionTimeoutMillis: 5000
  });
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${source.pathname.slice(1)}"`);
  } finally {
    await admin.end();
  }
  const database = new Client({
    connectionString: source.toString(),
    connectionTimeoutMillis: 5000
  });
  const tenant = randomUUID(),
    otherTenant = randomUUID();
  const key = {
    condominiumId: tenant,
    requestHash: "a".repeat(64),
    policyRevision: "synthetic-only"
  };
  const resultJson = JSON.stringify({
    text: "Resultado inteiramente fictício anterior à atualização."
  });
  const record: HostedCallRecord = {
    ...key,
    owner: randomUUID(),
    status: "completed",
    documentVersionIds: [],
    period: new Date().toISOString().slice(0, 10),
    currency: "USD",
    tariffVersion: "synthetic-before-045",
    commitment: 7,
    leaseUntil: 0,
    resultJson,
    resultSha256: hostedCallResultHash(resultJson)
  };
  try {
    phase = "baseline";
    await database.connect();
    assert.equal(
      (await database.query("SELECT current_database() AS name")).rows[0]?.name,
      source.pathname.slice(1)
    );
    await database.query(
      "CREATE SCHEMA ops_control; CREATE TABLE ops_control.environment(purpose text,data_policy text); INSERT INTO ops_control.environment VALUES('source','synthetic-local-only')"
    );
    await migrateDatabase(database, before);
    await database.query(
      "INSERT INTO app.condominiums(id,display_name,status) VALUES($1,'FICTÍCIO A','active'),($2,'FICTÍCIO B','active')",
      [tenant, otherTenant]
    );
    await database.query("INSERT INTO app.hosted_call_daily(period,committed) VALUES($1,7)", [
      record.period
    ]);
    await database.query(
      "INSERT INTO app.hosted_call_records(condominium_id,request_hash,record) VALUES($1,$2,$3::jsonb)",
      [tenant, key.requestHash, JSON.stringify(record)]
    );
    phase = "upgrade";
    assert.deepEqual(await migrateDatabase(database), ["045_hosted_document_brl.sql"]);
    phase = "legacy_preservation";
    assert.deepEqual(
      (await database.query("SELECT currency,committed::text FROM app.hosted_call_daily")).rows,
      [{ currency: "USD", committed: "7" }]
    );
    assert.deepEqual(
      (
        await database.query("SELECT record FROM app.hosted_call_records WHERE condominium_id=$1", [
          tenant
        ])
      ).rows[0]?.record,
      record
    );
    const pool = new Pool({
      connectionString: source.toString(),
      max: 2,
      connectionTimeoutMillis: 5000
    });
    try {
      const ledger = createPostgresHostedCallLedger(pool);
      const currencyBudget = (currency: "USD" | "BRL") => ({
        currency,
        tariffVersion: "synthetic",
        maximumCostMicrounits: 10,
        tenantDailyLimitMicrounits: 10,
        globalDailyLimitMicrounits: 10
      });
      phase = "brl";
      const brlKey = { ...key, requestHash: "b".repeat(64) };
      const reserved = await ledger.reserve(brlKey, currencyBudget("BRL"));
      assert.equal(reserved.status, "reserved");
      if (reserved.status !== "reserved") throw new Error();
      await ledger.dispatch(brlKey, reserved.owner);
      await ledger.complete(brlKey, reserved.owner, { text: "FICTÍCIO BRL" });
      assert.deepEqual(await ledger.reserve(brlKey, currencyBudget("BRL")), {
        status: "completed",
        value: { text: "FICTÍCIO BRL" }
      });
      assert.deepEqual(await ledger.reserve(key, currencyBudget("USD")), {
        status: "completed",
        value: JSON.parse(resultJson)
      });
      await assert.rejects(ledger.reserve(key, currencyBudget("BRL")), {
        code: "call_policy_conflict"
      });
      await assert.rejects(
        ledger.reserve({ ...key, requestHash: "c".repeat(64) }, currencyBudget("BRL")),
        { code: "budget_exceeded" }
      );
      assert.deepEqual(
        (
          await database.query(
            "SELECT currency,committed::text FROM app.hosted_call_daily ORDER BY currency"
          )
        ).rows,
        [
          { currency: "BRL", committed: "10" },
          { currency: "USD", committed: "7" }
        ]
      );
    } finally {
      await pool.end();
    }
    phase = "permissions";
    for (const role of ["app_runtime", "app_worker"]) {
      await database.query("BEGIN");
      try {
        await database.query(`SET LOCAL ROLE ${role}`);
        await assert.rejects(database.query("SELECT record FROM app.hosted_call_records"), {
          code: "42501"
        });
      } finally {
        await database.query("ROLLBACK");
      }
    }
    await database.query("BEGIN");
    try {
      await database.query("SET LOCAL ROLE app_ai_executor");
      await database.query("SELECT set_config('app.condominium_id',$1,true)", [otherTenant]);
      assert.equal(
        (await database.query("SELECT record FROM app.hosted_call_records")).rowCount,
        0
      );
    } finally {
      await database.query("ROLLBACK");
    }
    const rls = await database.query(
      "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid IN ('app.hosted_call_daily'::regclass,'app.hosted_call_records'::regclass)"
    );
    assert.equal(rls.rowCount, 2);
    assert.ok(rls.rows.every((r) => r.relrowsecurity && r.relforcerowsecurity));
    assert.equal(
      (await database.query("SELECT rolcanlogin FROM pg_roles WHERE rolname='app_ai_executor'"))
        .rows[0]?.rolcanlogin,
      false
    );
    phase = "document_activation";
    await verifyHostedDocumentActivation(
      database,
      source,
      (step) => {
        phase = `document_activation_${step}`;
      },
      directory
    );
  } finally {
    await database.end();
  }
  for (const item of inputs)
    assert.equal(hash(await readFile(join(defaultMigrationsDirectory, item.name))), item.sha256);
  await writeFile(
    join(directory, "result.json"),
    JSON.stringify(
      {
        passed: true,
        suite: "visual",
        providerCalls: 0,
        activationAuthorized: false,
        buildAndReportsExclusive: true,
        databaseName: source.pathname.slice(1),
        legacyUsdPreserved: true,
        brlSeparated: true,
        crossTenantDenied: true,
        runtimeAndWorkerDenied: true,
        rlsPreserved: true,
        restrictedDocumentWorkerVerified: true,
        paidResultReusedAfterPersistenceFailure: true,
        liveMembershipAndLeaseVerified: true,
        parentPolicyReconciliationVerified: true,
        migrationInputs: inputs
      },
      null,
      2
    )
  );
  console.log(
    JSON.stringify({ code: "pilot_local_integration_passed", reportDirectory: directory })
  );
} catch (error) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  console.error(
    JSON.stringify({
      code: "pilot_visual_postgres_failed",
      phase,
      sqlState: /^[0-9A-Z]{5}$/u.test(code) ? code : null,
      providerCalls: 0,
      activationAuthorized: false
    })
  );
  process.exitCode = 1;
}
