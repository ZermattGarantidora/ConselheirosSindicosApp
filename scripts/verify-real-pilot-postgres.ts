import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Client, Pool } from "pg";
import { parseRealPilotRehearsal } from "./real-pilot-rehearsal-mode.js";
import { defaultMigrationsDirectory, migrateDatabase } from "./database-migrations.js";
import {
  captureConsumptionLedgers,
  assertConsumptionLedgersPreserved
} from "./sql-consumption-preservation.js";
import { realPilotFixture, realFixtureAdmin } from "../tests/fixtures/real-pilot.js";
import {
  observedFixtureUser,
  observedFixtureCondominium
} from "../tests/fixtures/observed-execution.js";
import {
  assertRealPilotReady,
  createRealPilotAuthorization,
  createRealPilotApiOperationControl
} from "../apps/api/security/real-pilot-authorization.js";
import {
  realPilotConfiguration,
  realPilotCapabilitiesRevision
} from "../apps/api/security/real-pilot-configuration.js";
import { budgetDigest, type BudgetRequest } from "../apps/api/security/operation-budget.js";
import { createSyntheticPdf } from "../tests/fixtures/synthetic-pdfs.js";
import { createPostgresOperationBudgetStore } from "../apps/api/security/postgres-operation-budget-store.js";
import { createPostgresObservedOperationBudgetStore } from "../apps/api/security/postgres-observed-operation-budget-store.js";
import { createObservedApiOperationControl } from "../apps/api/security/observed-execution.js";
import { captureRecoveryInventory } from "./pilot-recovery.js";
import { assertPopulatedPilotLedgers } from "./real-pilot-recovery-contract.js";

// Explicit synthetic rehearsal only. No .env, remote URLs, existing product database, DROP or TRUNCATE.
let database: Client | undefined,
  pool: Pool | undefined,
  phase = "guards",
  output: string | undefined;
try {
  const { adminUrl } = parseRealPilotRehearsal(process.argv.slice(2), process.env);
  const name = `alvitra_real_pilot_${randomUUID().replaceAll("-", "")}`;
  assert.match(name, /^alvitra_real_pilot_[a-f0-9]{32}$/u);
  const admin = new Client({
    connectionString: adminUrl.toString(),
    connectionTimeoutMillis: 5000
  });
  try {
    await admin.connect();
    assert.equal(
      Math.floor(
        Number((await admin.query("SHOW server_version_num")).rows[0]?.server_version_num) / 10000
      ),
      17
    );
    phase = "create_new_owned_synthetic_database";
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  database = new Client({ connectionString: url.toString(), connectionTimeoutMillis: 5000 });
  await database.connect();
  assert.equal((await database.query("SELECT current_database() AS name")).rows[0]?.name, name);
  await database.query(
    "CREATE SCHEMA real_pilot_control; CREATE TABLE real_pilot_control.marker(purpose text); INSERT INTO real_pilot_control.marker VALUES('synthetic-real-pilot-only')"
  );
  output = resolve(".local/real-pilot", name);
  await mkdir(output, { recursive: true });
  const migrations = join(output, "migrations");
  await mkdir(migrations);
  for (const file of (await readdir(defaultMigrationsDirectory))
    .filter((f) => /^\d{3}_.+\.sql$/u.test(f) && f < "051_")
    .sort())
    await writeFile(
      join(migrations, file),
      await readFile(join(defaultMigrationsDirectory, file)),
      { flag: "wx" }
    );
  phase = "legacy_migrations";
  await migrateDatabase(database, migrations);
  const f = realPilotFixture(Date.now()),
    policy = f.configuration.observed.consumption,
    binding = f.configuration.observed.binding;
  pool = new Pool({ connectionString: url.toString(), max: 4, connectionTimeoutMillis: 5000 });
  for (const user of [...f.capabilities.allowedUserIds, realFixtureAdmin])
    await database.query("INSERT INTO app.users(id,auth_subject,status) VALUES($1,$2,'active')", [
      user,
      `synthetic-real-pilot:${user}`
    ]);
  await database.query(
    "INSERT INTO app.condominiums(id,display_name,status) VALUES($1,'FICTICIO. Piloto isolado','active')",
    [observedFixtureCondominium]
  );
  await database.query(
    "INSERT INTO app.memberships(id,user_id,condominium_id,role_key,status,valid_from,revision) VALUES($1,$2,$3,'manager','active',now()-interval '1 hour','synthetic-binding-membership')",
    [randomUUID(), observedFixtureUser, observedFixtureCondominium]
  );
  phase = "seed_nonempty_legacy_brl_evidence";
  const legacyRevision = "a".repeat(64);
  await database.query(
    "UPDATE app.operation_budget_policy SET enabled=true,revision=$1,currency='BRL',scope_daily_cost=1000,global_daily_cost=2000,scope_daily_operations=100,global_daily_operations=200,scope_concurrent=10,global_concurrent=20",
    [legacyRevision]
  );
  const legacyRequest: BudgetRequest = {
    scope: f.operation.scope,
    operationId: randomUUID(),
    kind: "question",
    payloadHash: budgetDigest("FICTICIO. Recibo legado"),
    policyRevision: legacyRevision,
    maximumCostMicrounits: 7
  };
  const legacyStore = createPostgresOperationBudgetStore(pool);
  await legacyStore.mutate("reserve", legacyRequest);
  await legacyStore.mutate("start", legacyRequest, { token: "a".repeat(43) });
  await legacyStore.mutate("unknown", legacyRequest, { token: "a".repeat(43) });
  const oldHash = budgetDigest("FICTICIO. Chamada legada incerta");
  const oldPeriod = new Date().toISOString().slice(0, 10);
  await database.query(
    "INSERT INTO app.hosted_call_daily(period,currency,committed) VALUES($1::date,'BRL',7)",
    [oldPeriod]
  );
  await database.query(
    "INSERT INTO app.hosted_call_records(condominium_id,request_hash,record) VALUES($1,$2,$3::jsonb)",
    [
      observedFixtureCondominium,
      oldHash,
      JSON.stringify({
        condominiumId: observedFixtureCondominium,
        requestHash: oldHash,
        policyRevision: legacyRevision,
        documentVersionIds: [],
        owner: randomUUID(),
        status: "uncertain",
        period: oldPeriod,
        currency: "BRL",
        tariffVersion: "synthetic-legacy",
        commitment: 7,
        leaseUntil: Date.now() - 1
      })
    ]
  );
  const before = await captureConsumptionLedgers(database, false);
  assertPopulatedPilotLedgers(before, false);
  for (const file of ["052_observed_consumption_usd.sql", "053_observed_execution_binding.sql"]) {
    await writeFile(
      join(migrations, file),
      await readFile(join(defaultMigrationsDirectory, "prepared", file)),
      { flag: "wx" }
    );
    phase = `prepared_${file.slice(0, 3)}`;
    await migrateDatabase(database, migrations);
  }
  assertConsumptionLedgersPreserved(before, await captureConsumptionLedgers(database, false));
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
  await database.query(
    "INSERT INTO app.observed_execution_bindings(consumption_revision,execution_revision,revision,version,namespace,approval_reference,execution_policy) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)",
    [
      policy.revision,
      binding.executionPolicyRevision,
      binding.revision,
      1,
      "real-usd",
      binding.approvalReference,
      JSON.stringify(f.execution)
    ]
  );
  phase = "seed_nonempty_observed_unknown_before_054";
  const unknownOperation = { ...f.operation, requestKey: "synthetic-real-pilot-unknown" };
  const unknownProof = createObservedApiOperationControl({
    pool,
    configuration: f.configuration.observed
  }).replayProof!(unknownOperation);
  const observedStore = createPostgresObservedOperationBudgetStore(pool);
  await observedStore.mutate("reserve", unknownProof);
  await observedStore.mutate("start", unknownProof, { token: "b".repeat(43) });
  await observedStore.mutate("unknown", unknownProof, { token: "b".repeat(43) });
  const observedBefore = await captureConsumptionLedgers(database, true);
  assertPopulatedPilotLedgers(observedBefore, true);
  phase = "prepared_054_with_existing_receipts";
  const capabilityMigration = "054_real_pilot_capabilities.sql";
  await writeFile(
    join(migrations, capabilityMigration),
    await readFile(join(defaultMigrationsDirectory, "prepared", capabilityMigration)),
    { flag: "wx" }
  );
  await migrateDatabase(database, migrations);
  assertConsumptionLedgersPreserved(
    observedBefore,
    await captureConsumptionLedgers(database, true)
  );
  assert.equal(
    (await database.query("SELECT count(*)::int AS n FROM app.real_pilot_capabilities")).rows[0]?.n,
    0
  );
  phase = "empty_configuration_denies";
  await assert.rejects(assertRealPilotReady({ pool, configuration: f.configuration }));
  await database.query(
    "INSERT INTO app.real_pilot_capabilities(consumption_revision,revision,capabilities) VALUES($1,$2,$3::jsonb)",
    [policy.revision, f.capabilities.revision, JSON.stringify(f.capabilities)]
  );
  await assertRealPilotReady({ pool, configuration: f.configuration });
  phase = "immutable_complete_capabilities";
  const { revision: _revision, ...definition } = f.capabilities;
  void _revision;
  const changed = { ...definition, ocr: { ...definition.ocr, maximumCostMicrounits: 31 } };
  await assert.rejects(
    assertRealPilotReady({
      pool,
      configuration: realPilotConfiguration(f.environment, f.input, {
        ...changed,
        revision: realPilotCapabilitiesRevision(changed)
      })
    })
  );
  for (const sql of [
    "UPDATE app.real_pilot_capabilities SET revision=repeat('a',64)",
    "DELETE FROM app.real_pilot_capabilities"
  ])
    await assert.rejects(database.query(sql), /observed_execution_binding_immutable/u);
  const control = createRealPilotApiOperationControl({ pool, configuration: f.configuration });
  let effects = 0;
  await control.execute(f.operation, async () => {
    effects++;
    return "FICTICIO. Efeito local.";
  });
  await assert.rejects(
    control.execute(f.operation, async () => {
      effects++;
      return "duplicate";
    })
  );
  assert.equal(effects, 1);
  phase = "authoring_current_chat";
  const chatId = randomUUID();
  await database.query(
    "INSERT INTO app.chats(condominium_id,owner_user_id,id,title) VALUES($1,$2,$3,'FICTICIO')",
    [observedFixtureCondominium, observedFixtureUser, chatId]
  );
  const proof: BudgetRequest = {
    ...control.replayProof!(f.operation),
    operationId: randomUUID(),
    kind: "document_write",
    payloadHash: budgetDigest("FICTICIO"),
    maximumCostMicrounits: 40
  };
  const authorizer = createRealPilotAuthorization({ pool, configuration: f.configuration });
  const context = {
    kind: "authoring" as const,
    chatId,
    sourceHash: budgetDigest([]),
    documentVersionIds: []
  };
  assert.equal(await authorizer.authorize(proof, context), true);
  assert.equal(await authorizer.authorize(proof, { ...context, chatId: randomUUID() }), false);
  await database.query("UPDATE app.chats SET hidden_at=clock_timestamp() WHERE id=$1", [chatId]);
  assert.equal(await authorizer.authorize(proof, context), false);
  phase = "document_current_job";
  const storageId = randomUUID(),
    documentId = randomUUID(),
    versionId = randomUUID(),
    jobId = randomUUID();
  const content = createSyntheticPdf([null]),
    hash = createHash("sha256").update(content).digest("hex");
  await database.query(
    "INSERT INTO app.storage_objects(condominium_id,id,object_kind,storage_key,content_sha256,size_bytes,media_type,created_by_user_id) VALUES($1,$2,'document_original',$3,$4,$5,'application/pdf',$6)",
    [
      observedFixtureCondominium,
      storageId,
      `synthetic/${storageId}`,
      hash,
      content.length,
      observedFixtureUser
    ]
  );
  await database.query(
    "INSERT INTO app.documents(condominium_id,id,title,document_type,status,created_by_user_id) VALUES($1,$2,'FICTICIO','other','active',$3)",
    [observedFixtureCondominium, documentId, observedFixtureUser]
  );
  await database.query(
    "INSERT INTO app.document_versions(condominium_id,id,document_id,version_number,storage_object_id,content_sha256,media_type,size_bytes,source_kind,uploaded_by_user_id) VALUES($1,$2,$3,1,$4,$5,'application/pdf',$6,'user_upload',$7)",
    [
      observedFixtureCondominium,
      versionId,
      documentId,
      storageId,
      hash,
      content.length,
      observedFixtureUser
    ]
  );
  await database.query(
    "INSERT INTO app.document_original_contents(condominium_id,storage_object_id,content,created_by_user_id) VALUES($1,$2,$3,$4)",
    [observedFixtureCondominium, storageId, content, observedFixtureUser]
  );
  await database.query(
    "INSERT INTO app.processing_jobs(condominium_id,id,document_version_id,job_type,status,attempt_count,max_attempts,idempotency_key,leased_at,lease_expires_at) VALUES($1,$2,$3,'ocr','processing',1,3,$4,clock_timestamp(),clock_timestamp()+interval '5 minutes')",
    [observedFixtureCondominium, jobId, versionId, `synthetic:${jobId}`]
  );
  await database.query(
    "INSERT INTO app.document_version_states(condominium_id,document_version_id,processing_status,validity_status,current_processing_job_id) VALUES($1,$2,'processing','confirmed',$3)",
    [observedFixtureCondominium, versionId, jobId]
  );
  const documentProof = { ...proof, kind: "pdf_ocr" as const, maximumCostMicrounits: 30 };
  const documentContext = {
    kind: "document" as const,
    jobId,
    attemptCount: 1,
    documentVersionId: versionId,
    contentSha256: hash,
    mediaType: "application/pdf",
    sizeBytes: content.length
  };
  const worker = createRealPilotAuthorization({
    pool,
    configuration: f.configuration,
    role: "app_worker"
  });
  assert.equal(await worker.authorize(documentProof, documentContext), true);
  assert.equal(
    await worker.authorize(documentProof, { ...documentContext, attemptCount: 2 }),
    false
  );
  assert.equal(
    await worker.authorize(documentProof, { ...documentContext, contentSha256: "a".repeat(64) }),
    false
  );
  await database.query(
    "UPDATE app.processing_jobs SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
    [jobId]
  );
  assert.equal(await worker.authorize(documentProof, documentContext), false);
  phase = "private_acl_and_revocation";
  for (const role of ["app_runtime", "app_worker"]) {
    await database.query(`SET ROLE ${role}`);
    try {
      await assert.rejects(
        database.query("SELECT * FROM app.real_pilot_capabilities"),
        /permission denied/u
      );
    } finally {
      await database.query("RESET ROLE");
    }
  }
  await database.query("GRANT SELECT ON app.real_pilot_capabilities TO app_runtime");
  await assert.rejects(assertRealPilotReady({ pool, configuration: f.configuration }));
  await database.query("REVOKE SELECT ON app.real_pilot_capabilities FROM app_runtime");
  await database.query("UPDATE app.users SET status='blocked' WHERE id=$1", [realFixtureAdmin]);
  await assert.rejects(assertRealPilotReady({ pool, configuration: f.configuration }));
  await database.query("UPDATE app.users SET status='active' WHERE id=$1", [realFixtureAdmin]);
  await assertRealPilotReady({ pool, configuration: f.configuration });
  assertConsumptionLedgersPreserved(before, await captureConsumptionLedgers(database, false));
  phase = "prepare_frozen_synthetic_recovery_evidence";
  const ledgers = await captureConsumptionLedgers(database, true);
  assertPopulatedPilotLedgers(ledgers, true);
  await database.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  let inventory;
  try {
    inventory = await captureRecoveryInventory(database);
    await database.query("COMMIT");
  } catch (error) {
    await database.query("ROLLBACK");
    throw error;
  }
  const { revalidate: _revalidate, ...completedOperation } = f.operation;
  void _revalidate;
  const { revalidate: _unknown, ...unknownReplay } = unknownOperation;
  void _unknown;
  await writeFile(
    join(output, "recovery-input.json"),
    JSON.stringify(
      {
        version: 1,
        purpose: "synthetic-real-pilot-recovery",
        sourceDatabase: name,
        fixtureFile: f.file,
        inventory,
        ledgers,
        completedOperation,
        unknownOperation: unknownReplay
      },
      null,
      2
    ),
    { flag: "wx" }
  );
  await writeFile(
    join(output, "result.json"),
    JSON.stringify(
      {
        passed: true,
        phase: "complete",
        activationAuthorized: false,
        providerCalls: 0,
        realDataUsed: false,
        databaseKeptInQuarantine: true,
        sourceDatabase: name,
        nonemptyLegacyAndObservedEvidence: true,
        restoreExecuted: false,
        effects
      },
      null,
      2
    ),
    { flag: "wx" }
  );
  process.stdout.write("Ensaio sintético real-pilot concluído; nenhuma ativação operacional.\n");
} catch {
  if (output)
    await writeFile(
      join(output, "failure.json"),
      JSON.stringify({
        passed: false,
        phase,
        activationAuthorized: false,
        providerCalls: 0,
        realDataUsed: false
      }),
      { flag: "wx" }
    ).catch(() => undefined);
  process.stderr.write(`Ensaio real-pilot negado ou incompleto: ${phase}.\n`);
  process.exitCode = 1;
} finally {
  await pool?.end();
  await database?.end();
}
