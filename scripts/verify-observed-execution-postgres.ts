import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Client, Pool } from "pg";
import { defaultMigrationsDirectory, migrateDatabase } from "./database-migrations.js";
import {
  parseObservedExecutionRehearsal,
  observedExecutionSqlConfirmation
} from "./observed-execution-rehearsal-mode.js";
import {
  captureConsumptionLedgers,
  assertConsumptionLedgersPreserved
} from "./sql-consumption-preservation.js";
import {
  assertObservedExecutionReady,
  createObservedApiOperationControl,
  createObservedExecutionAuthorizer,
  observedApiExecutionConfiguration,
  observedExecutionBindingRevision
} from "../apps/api/security/observed-execution.js";
import { budgetDigest, type OperationBudgetStore } from "../apps/api/security/operation-budget.js";
import { createPostgresObservedOperationBudgetStore } from "../apps/api/security/postgres-observed-operation-budget-store.js";
import {
  observedExecutionFixture,
  observedFixtureUser,
  observedFixtureCondominium
} from "../tests/fixtures/observed-execution.js";

// Independent explicit suite, PostgreSQL 17, new random database only. Never loads .env.
let phase = "guards",
  directory: string | undefined,
  database: Client | undefined,
  pool: Pool | undefined;
try {
  const { adminUrl } = parseObservedExecutionRehearsal(process.argv.slice(2), process.env);
  const runId = randomUUID().replaceAll("-", ""),
    name = `alvitra_execution_${runId}`;
  assert.match(name, /^alvitra_execution_[a-f0-9]{32}$/u);
  directory = resolve(".local/observed-execution", `postgres-${runId}`);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const migrations = join(directory, "migrations");
  await mkdir(migrations);
  const admin = new Client({
    connectionString: adminUrl.toString(),
    connectionTimeoutMillis: 5000
  });
  let serverVersionNumber: number;
  try {
    phase = "validate_postgresql_17";
    await admin.connect();
    serverVersionNumber = Number(
      (await admin.query("SHOW server_version_num")).rows[0]?.server_version_num
    );
    assert.equal(Math.floor(serverVersionNumber / 10000), 17);
    phase = "create_owned_database";
    // Failure on an existing name must terminate. No IF NOT EXISTS, reuse, DROP or cleanup.
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  const source = new URL(adminUrl);
  source.pathname = `/${name}`;
  database = new Client({ connectionString: source.toString(), connectionTimeoutMillis: 5000 });
  await database.connect();
  assert.equal((await database.query("SELECT current_database() AS name")).rows[0]?.name, name);
  await database.query(
    "CREATE SCHEMA execution_control; CREATE TABLE execution_control.environment(purpose text,data_policy text); INSERT INTO execution_control.environment VALUES('execution-binding-test','synthetic-local-only')"
  );
  const migrationInputs: { file: string; sha256: string }[] = [];
  for (const file of (await readdir(defaultMigrationsDirectory))
    .filter((file) => /^\d{3}_.+\.sql$/u.test(file) && file < "051_")
    .sort()) {
    const bytes = await readFile(join(defaultMigrationsDirectory, file));
    migrationInputs.push({ file, sha256: createHash("sha256").update(bytes).digest("hex") });
    await writeFile(join(migrations, file), bytes, { flag: "wx" });
  }
  phase = "migrate_legacy";
  await migrateDatabase(database, migrations);
  assert(migrationInputs.some((input) => input.file.startsWith("050_")));
  const legacyBefore = await captureConsumptionLedgers(database, false);
  for (const file of ["052_observed_consumption_usd.sql", "053_observed_execution_binding.sql"]) {
    const bytes = await readFile(join(defaultMigrationsDirectory, "prepared", file));
    migrationInputs.push({ file, sha256: createHash("sha256").update(bytes).digest("hex") });
    await writeFile(join(migrations, file), bytes, { flag: "wx" });
    phase = `apply_${file.slice(0, 3)}_to_owned_synthetic_database`;
    await migrateDatabase(database, migrations);
  }
  assertConsumptionLedgersPreserved(legacyBefore, await captureConsumptionLedgers(database, false));
  for (const table of ["observed_consumption_policy", "observed_execution_bindings"])
    assert.equal(
      (await database.query(`SELECT count(*)::int AS count FROM app.${table}`)).rows[0]?.count,
      0
    );
  pool = new Pool({ connectionString: source.toString(), connectionTimeoutMillis: 5000, max: 4 });
  const f = observedExecutionFixture(Date.now());
  const { configuration, operation } = f;
  const policy = configuration.consumption,
    binding = configuration.binding;
  phase = "empty_prepared_binding_denied";
  await assert.rejects(assertObservedExecutionReady(pool, configuration));
  phase = "create_synthetic_identity";
  const authSubject = `synthetic-execution:${observedFixtureUser}`;
  await database.query(
    "INSERT INTO app.users(id,auth_subject,status) VALUES($1::uuid,$2::text,'active')",
    [observedFixtureUser, authSubject]
  );
  assert.deepEqual(
    (
      await database.query<{ id: string; auth_subject: string }>(
        "SELECT id::text AS id,auth_subject FROM app.users WHERE id=$1::uuid",
        [observedFixtureUser]
      )
    ).rows,
    [{ id: observedFixtureUser, auth_subject: authSubject }]
  );
  await database.query(
    "INSERT INTO app.condominiums(id,display_name,status) VALUES($1,'FICTICIO. Vinculo de execucao','active')",
    [observedFixtureCondominium]
  );
  await database.query(
    "INSERT INTO app.memberships(id,user_id,condominium_id,role_key,status,valid_from,revision) VALUES($1,$2,$3,'manager','active',now()-interval '1 hour','synthetic-binding-membership')",
    [randomUUID(), observedFixtureUser, observedFixtureCondominium]
  );
  phase = "configure_owned_synthetic_binding";
  await database.query(
    "INSERT INTO app.observed_consumption_policy(namespace,version,monetary_mode,currency,enabled,revision,approval_reference,data_policy_revision,starts_at,expires_at,allowed_user_ids,scope_daily_operations,global_daily_operations,scope_concurrent,global_concurrent) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)",
    [
      policy.namespace,
      policy.version,
      policy.monetaryMode,
      policy.currency,
      policy.enabled,
      policy.revision,
      policy.approvalReference,
      policy.dataPolicyRevision,
      policy.startsAt,
      policy.expiresAt,
      policy.allowedUserIds,
      policy.scopeDailyOperations,
      policy.globalDailyOperations,
      policy.scopeConcurrent,
      policy.globalConcurrent
    ]
  );
  const insertBinding =
    "INSERT INTO app.observed_execution_bindings(consumption_revision,execution_revision,revision,version,namespace,approval_reference,execution_policy) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)";
  const bindingValues = [
    binding.consumptionPolicyRevision,
    binding.executionPolicyRevision,
    binding.revision,
    binding.version,
    binding.namespace,
    binding.approvalReference,
    JSON.stringify(configuration.execution.policy)
  ];
  await database.query(insertBinding, bindingValues);
  await assertObservedExecutionReady(pool, configuration);
  const control = createObservedApiOperationControl({ pool, configuration });
  const permit = createObservedExecutionAuthorizer({ pool, configuration });
  const proof = control.replayProof!(operation);
  phase = "synthetic_effect_once_and_usd_receipt";
  let effects = 0;
  assert.equal(
    await control.execute(operation, async () => {
      effects++;
      return "FICTICIO. Resposta.";
    }),
    "FICTICIO. Resposta."
  );
  await assert.rejects(
    control.execute(operation, async () => {
      effects++;
      return "duplicate";
    })
  );
  assert.equal(effects, 1);
  assert.equal(await control.authorizeReplay!(proof, async () => true), true);
  assert.equal(
    (
      await database.query(
        "SELECT currency,state FROM app.observed_operation_receipts WHERE operation_id=$1",
        [proof.operationId]
      )
    ).rows[0]?.currency,
    "USD"
  );
  phase = "immutable_execution_and_quotes";
  for (const changed of [
    { ...f.execution, answerModel: "synthetic-model" },
    {
      ...f.execution,
      maximumCostMicrounits: { ...f.execution.maximumCostMicrounits, question: 21 }
    }
  ]) {
    const definition = {
      version: binding.version,
      namespace: binding.namespace,
      approvalReference: binding.approvalReference,
      executionPolicyRevision: budgetDigest(changed),
      consumptionPolicyRevision: binding.consumptionPolicyRevision
    };
    const changedInput = {
      consumptionPolicy: policy,
      binding: { ...definition, revision: observedExecutionBindingRevision(definition) }
    };
    const changedConfiguration = observedApiExecutionConfiguration(
      {
        ...f.environment,
        OPENAI_ANSWER_MODEL: changed.answerModel,
        ALVITRA_PERSISTENT_EXECUTION_POLICY: JSON.stringify(changed)
      },
      changedInput
    )!;
    await assert.rejects(assertObservedExecutionReady(pool, changedConfiguration));
    assert.equal(
      await createObservedExecutionAuthorizer({ pool, configuration: changedConfiguration })(proof),
      false
    );
    await assert.rejects(
      database.query(insertBinding, [
        policy.revision,
        definition.executionPolicyRevision,
        changedInput.binding.revision,
        1,
        "real-usd",
        binding.approvalReference,
        JSON.stringify(changed)
      ])
    );
  }
  for (const sql of [
    "UPDATE app.observed_execution_bindings SET execution_revision=repeat('a',64)",
    "DELETE FROM app.observed_execution_bindings",
    "TRUNCATE app.observed_execution_bindings"
  ])
    await assert.rejects(database.query(sql), /observed_execution_binding_immutable/u);
  phase = "scope_and_revocation";
  assert.equal(await permit({ ...proof, maximumCostMicrounits: 1 }), false);
  if (proof.scope.kind !== "tenant") throw new Error("synthetic scope");
  assert.equal(
    await permit({ ...proof, scope: { ...proof.scope, membershipRevision: "revoked" } }),
    false
  );
  assert.equal(
    await permit({ ...proof, scope: { ...proof.scope, condominiumId: randomUUID() } }),
    false
  );
  await database.query(
    "UPDATE app.memberships SET status='revoked',revoked_at=clock_timestamp() WHERE user_id=$1",
    [observedFixtureUser]
  );
  assert.equal(await control.authorizeReplay!(proof, async () => true), false);
  await database.query(
    "UPDATE app.memberships SET status='active',revoked_at=NULL WHERE user_id=$1",
    [observedFixtureUser]
  );
  phase = "revocation_after_claim_preserves_unknown";
  const backing = createPostgresObservedOperationBudgetStore(pool);
  const store: OperationBudgetStore = {
    mutate: async (action, request, details) => {
      const result = await backing.mutate(action, request, details);
      if (action === "start")
        await database!.query("UPDATE app.observed_consumption_policy SET enabled=false");
      return result;
    }
  };
  const guarded = createObservedApiOperationControl({ pool, configuration, store });
  const revokedOperation = { ...operation, requestKey: "synthetic-revoke-during-claim" };
  await assert.rejects(
    guarded.execute(revokedOperation, async () => {
      effects++;
      return "must-not-send";
    })
  );
  assert.equal(effects, 1);
  assert.equal(
    (
      await database.query(
        "SELECT state FROM app.observed_operation_receipts WHERE operation_id=$1",
        [guarded.replayProof!(revokedOperation).operationId]
      )
    ).rows[0]?.state,
    "unknown"
  );
  await database.query("UPDATE app.observed_consumption_policy SET enabled=true");
  await assert.rejects(
    control.execute(revokedOperation, async () => {
      effects++;
      return "must-not-retry";
    })
  );
  assert.equal(effects, 1);
  phase = "rls_acl_and_preflight_negatives";
  for (const role of ["app_runtime", "app_worker"]) {
    await database.query(`SET ROLE ${role}`);
    try {
      await assert.rejects(
        database.query("SELECT * FROM app.observed_execution_bindings"),
        /permission denied/u
      );
    } finally {
      await database.query("RESET ROLE");
    }
  }
  await database.query("GRANT SELECT ON app.observed_execution_bindings TO app_runtime");
  await assert.rejects(assertObservedExecutionReady(pool, configuration));
  await database.query("REVOKE SELECT ON app.observed_execution_bindings FROM app_runtime");
  await database.query("ALTER TABLE app.observed_execution_bindings NO FORCE ROW LEVEL SECURITY");
  await assert.rejects(assertObservedExecutionReady(pool, configuration));
  await database.query("ALTER TABLE app.observed_execution_bindings FORCE ROW LEVEL SECURITY");
  await assertObservedExecutionReady(pool, configuration);
  assertConsumptionLedgersPreserved(legacyBefore, await captureConsumptionLedgers(database, false));
  const result = {
    passed: true,
    confirmation: observedExecutionSqlConfirmation,
    activationAuthorized: false,
    realDataUsed: false,
    externalAiCalls: 0,
    databaseName: name,
    databaseKeptInQuarantine: true,
    serverVersionNumber,
    serverVersionMajor: 17,
    phase: "complete",
    migrationInputs,
    legacyLedgers: legacyBefore,
    syntheticEffects: effects,
    cases: [
      "prepared-empty-denies",
      "synthetic-identity-uuid-and-text",
      "private-snapshot-binding",
      "usd-receipt-once",
      "logical-replay-current",
      "model-cost-mismatch",
      "binding-immutable",
      "scope-revoked",
      "after-claim-no-send",
      "unknown-no-retry",
      "private-rls-acl",
      "legacy-preserved"
    ]
  };
  await writeFile(join(directory, "result.json"), `${JSON.stringify(result, null, 2)}\n`, {
    flag: "wx"
  });
  process.stdout.write(
    "Ensaio de vinculo PostgreSQL 17 concluido apenas com dados ficticios; ativacao real negada.\n"
  );
} catch {
  if (directory)
    await writeFile(
      join(directory, "result.json"),
      `${JSON.stringify({ passed: false, phase, activationAuthorized: false, realDataUsed: false, externalAiCalls: 0 }, null, 2)}\n`
    ).catch(() => undefined);
  process.stderr.write(`Ensaio de vinculo negado ou incompleto na etapa ${phase}.\n`);
  process.exitCode = 1;
} finally {
  await pool?.end();
  await database?.end();
}
