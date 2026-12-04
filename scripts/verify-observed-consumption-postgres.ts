import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Client, Pool } from "pg";
import { defaultMigrationsDirectory, migrateDatabase } from "./database-migrations.js";
import { budgetDigest, type BudgetRequest } from "../apps/api/security/operation-budget.js";
import { hostedOperationId } from "../apps/api/security/hosted-operation-budget.js";
import { createPostgresOperationBudgetStore } from "../apps/api/security/postgres-operation-budget-store.js";
import { createPostgresObservedConsumption } from "../apps/api/security/postgres-observed-consumption.js";
import { createObservedConsumptionControls } from "../apps/api/security/observed-consumption.js";
import {
  observedPolicyRevision,
  type ObservedConsumptionPolicy
} from "../apps/api/security/observed-consumption-state.js";
import type { HostedCallKey } from "../apps/api/documents/hosted-call-ledger.js";
import {
  observedSqlConfirmation,
  parseObservedConsumptionRehearsal
} from "./observed-consumption-rehearsal-mode.js";
import {
  assertConsumptionLedgersPreserved,
  captureConsumptionLedgers
} from "./sql-consumption-preservation.js";

// A separate explicit invocation is required. Never loads .env or borrows an existing database.
const confirmation = observedSqlConfirmation;
let phase = "guards";
let directory: string | undefined;
let database: Client | undefined;
let pool: Pool | undefined;
try {
  const { includeLargeOriginals, adminUrl } = parseObservedConsumptionRehearsal(
    process.argv.slice(2),
    process.env
  );
  const runId = randomUUID().replaceAll("-", "");
  const name = includeLargeOriginals ? "alvitra_large_synthetic_ci" : `alvitra_observe_${runId}`;
  directory = resolve(".local/observed-consumption", `postgres-${runId}`);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const migrations = join(directory, "migrations");
  await mkdir(migrations);
  const source = new URL(adminUrl);
  source.pathname = `/${name}`;
  const admin = new Client({
    connectionString: adminUrl.toString(),
    connectionTimeoutMillis: 5000
  });
  phase = "create_owned_database";
  let serverVersionMajor: number | undefined;
  let serverVersionNumber: number | undefined;
  try {
    await admin.connect();
    if (includeLargeOriginals) {
      phase = "validate_postgresql_17";
      const version = Number(
        (await admin.query("SHOW server_version_num")).rows[0]?.server_version_num
      );
      serverVersionNumber = version;
      serverVersionMajor = Math.floor(version / 10000);
      assert.equal(serverVersionMajor, 17);
      phase = "create_owned_database";
    }
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  database = new Client({ connectionString: source.toString(), connectionTimeoutMillis: 5000 });
  await database.connect();
  assert.equal((await database.query("SELECT current_database() AS name")).rows[0]?.name, name);
  await database.query(
    "CREATE SCHEMA observe_control; CREATE TABLE observe_control.environment(purpose text,data_policy text); INSERT INTO observe_control.environment VALUES('observed-consumption-test','synthetic-local-only')"
  );
  if (includeLargeOriginals) {
    await database.query(
      "CREATE TABLE public.large_original_test_guard (synthetic boolean PRIMARY KEY CHECK (synthetic)); INSERT INTO public.large_original_test_guard VALUES (true)"
    );
    await database.query(
      "SELECT set_config('alvitra.synthetic_confirmation', 'synthetic-ci-only', false)"
    );
  }
  const migrationInputs = [];
  for (const file of (await readdir(defaultMigrationsDirectory))
    .filter(
      (file) => /^\d{3}_.+\.sql$/u.test(file) && file < (includeLargeOriginals ? "051_" : "052_")
    )
    .sort()) {
    const bytes = await readFile(join(defaultMigrationsDirectory, file));
    migrationInputs.push({ file, sha256: createHash("sha256").update(bytes).digest("hex") });
    await writeFile(join(migrations, file), bytes, { flag: "wx" });
  }
  phase = "migrate_legacy";
  await migrateDatabase(database, migrations);
  const largeOriginalChecks: string[] = [];
  const suiteInputs: { file: string; sha256: string; phase: string }[] = [];
  const ledgerPreservation: {
    phase: string;
    digest: string;
    tables: { table: string; count: number }[];
  }[] = [];
  const checkLargeOriginals = async (label: string) => {
    phase = label;
    const file = "tests/sql/large-original-admission.sql",
      contents = await readFile(resolve(file));
    const observedApplied = label === "large_originals_after_052";
    const before = await captureConsumptionLedgers(database!, observedApplied);
    await database!.query(contents.toString("utf8"));
    assertConsumptionLedgersPreserved(
      before,
      await captureConsumptionLedgers(database!, observedApplied)
    );
    largeOriginalChecks.push(label);
    suiteInputs.push({
      file,
      sha256: createHash("sha256").update(contents).digest("hex"),
      phase: label
    });
    ledgerPreservation.push({
      phase: label,
      digest: budgetDigest(before),
      tables: before.map(({ table, count }) => ({ table, count }))
    });
  };
  if (includeLargeOriginals) {
    assert(migrationInputs.some((input) => input.file.startsWith("050_")));
    const file = "051_controlled_large_originals.sql",
      contents = await readFile(join(defaultMigrationsDirectory, "prepared", file));
    migrationInputs.push({ file, sha256: createHash("sha256").update(contents).digest("hex") });
    await writeFile(join(migrations, file), contents, { flag: "wx" });
    phase = "apply_051_to_owned_synthetic_database";
    await migrateDatabase(database, migrations);
    await checkLargeOriginals("large_originals_before_052");
  }
  const userId = randomUUID(),
    secondUser = randomUUID(),
    condominiumId = randomUUID(),
    otherCondominium = randomUUID();
  const membershipRevision = "synthetic-observed-membership";
  for (const id of [userId, secondUser])
    await database.query("INSERT INTO app.users(id,auth_subject,status) VALUES($1,$2,'active')", [
      id,
      id
    ]);
  for (const id of [condominiumId, otherCondominium])
    await database.query(
      "INSERT INTO app.condominiums(id,display_name,status) VALUES($1,'FICTÍCIO. Consumo observável','active')",
      [id]
    );
  for (const [actor, condo] of [
    [userId, condominiumId],
    [secondUser, condominiumId],
    [secondUser, otherCondominium]
  ])
    await database.query(
      "INSERT INTO app.memberships(id,user_id,condominium_id,role_key,status,valid_from,revision) VALUES($1,$2,$3,'manager','active',now()-interval '1 hour',$4)",
      [randomUUID(), actor, condo, membershipRevision]
    );
  pool = new Pool({ connectionString: source.toString(), connectionTimeoutMillis: 5000, max: 8 });
  const definition: Omit<ObservedConsumptionPolicy, "revision"> = {
    version: 3 as const,
    namespace: "real-usd" as const,
    monetaryMode: "observe" as const,
    currency: "USD" as const,
    enabled: true,
    approvalReference: "synthetic-local-test-only",
    dataPolicyRevision: "synthetic-observe-fixture",
    startsAt: new Date(Date.now() - 60_000).toISOString(),
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    allowedUserIds: [userId, secondUser],
    scopeDailyOperations: 100,
    globalDailyOperations: 200,
    scopeConcurrent: 20,
    globalConcurrent: 40
  };
  const policy: ObservedConsumptionPolicy = {
    ...definition,
    revision: observedPolicyRevision(definition)
  };
  const request = (id: string = randomUUID(), revision = policy.revision): BudgetRequest => ({
    scope: { kind: "tenant", userId, condominiumId, membershipRevision },
    operationId: id,
    kind: "question",
    payloadHash: budgetDigest("synthetic-input"),
    policyRevision: revision,
    maximumCostMicrounits: 80_000_000
  });
  const legacy = createPostgresOperationBudgetStore(pool);
  const legacyRevision = "a".repeat(64);
  await database.query(
    "UPDATE app.operation_budget_policy SET enabled=true,revision=$1,currency='BRL',scope_daily_cost=100000000,global_daily_cost=100000000,scope_daily_operations=100,global_daily_operations=200,scope_concurrent=20,global_concurrent=40",
    [legacyRevision]
  );
  const old = request(randomUUID(), legacyRevision);
  await legacy.mutate("reserve", old);
  await legacy.mutate("start", old, { token: "a".repeat(43) });
  await legacy.mutate("unknown", old, { token: "a".repeat(43) });
  const oldCall: HostedCallKey = {
    condominiumId,
    requestHash: budgetDigest("synthetic-legacy-hosted"),
    policyRevision: legacyRevision,
    documentVersionIds: []
  };
  await database.query(
    "INSERT INTO app.hosted_call_daily(period,currency,committed) VALUES($1::date,'BRL',80000000)",
    [new Date().toISOString().slice(0, 10)]
  );
  await database.query(
    "INSERT INTO app.hosted_call_records(condominium_id,request_hash,record) VALUES($1,$2,$3::jsonb)",
    [
      condominiumId,
      oldCall.requestHash,
      JSON.stringify({
        ...oldCall,
        owner: randomUUID(),
        status: "uncertain",
        period: new Date().toISOString().slice(0, 10),
        currency: "BRL",
        tariffVersion: "synthetic-legacy",
        commitment: 80_000_000,
        leaseUntil: Date.now() - 1
      })
    ]
  );
  const before = await database.query(
    "SELECT to_jsonb(r) AS receipt FROM app.operation_budget_receipts r ORDER BY operation_id"
  );
  const oldCalls = await database.query(
    "SELECT record FROM app.hosted_call_records ORDER BY request_hash"
  );
  const file = "052_observed_consumption_usd.sql",
    bytes = await readFile(join(defaultMigrationsDirectory, "prepared", file));
  migrationInputs.push({ file, sha256: createHash("sha256").update(bytes).digest("hex") });
  await writeFile(join(migrations, file), bytes, { flag: "wx" });
  phase = "apply_052_to_owned_synthetic_database";
  await migrateDatabase(database, migrations);
  assert.deepEqual(
    (
      await database.query(
        "SELECT to_jsonb(r) AS receipt FROM app.operation_budget_receipts r ORDER BY operation_id"
      )
    ).rows,
    before.rows
  );
  assert.deepEqual(
    (await database.query("SELECT record FROM app.hosted_call_records ORDER BY request_hash")).rows,
    oldCalls.rows
  );
  assert.equal(
    (
      await database.query(
        "SELECT count(*)::int AS count FROM app.operation_consumption_identities WHERE namespace='legacy'"
      )
    ).rows[0]?.count,
    1
  );
  assert.equal(
    (
      await database.query(
        "SELECT count(*)::int AS count FROM app.hosted_consumption_identities WHERE namespace='legacy'"
      )
    ).rows[0]?.count,
    1
  );
  const authorize = async (item: BudgetRequest) => {
    if (item.scope.kind !== "tenant") return false;
    return (
      (
        await database!.query(
          "SELECT EXISTS(SELECT 1 FROM app.users u JOIN app.memberships m ON m.user_id=u.id JOIN app.condominiums c ON c.id=m.condominium_id WHERE u.id=$1 AND c.id=$2 AND u.status='active' AND m.status='active' AND c.status='active' AND m.revision=$3 AND m.valid_from<=clock_timestamp() AND (m.valid_until IS NULL OR m.valid_until>clock_timestamp())) AS allowed",
          [item.scope.userId, item.scope.condominiumId, item.scope.membershipRevision]
        )
      ).rows[0]?.allowed === true
    );
  };
  const ports = createPostgresObservedConsumption({
    policy,
    operationPool: pool,
    hostedPool: pool,
    authorizeHostedCall: async (key) => key.condominiumId === condominiumId && authorize(request())
  });
  assert.equal(await ports.isCurrent(policy), false);
  phase = "configure_synthetic_policy_only";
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
  assert.equal(await ports.isCurrent(policy), true);
  const controls = createObservedConsumptionControls({ policy, ports, authorize });
  const input = () => {
    const hash = budgetDigest(randomUUID());
    const key: HostedCallKey = {
      condominiumId,
      requestHash: hash,
      policyRevision: policy.revision,
      documentVersionIds: []
    };
    return {
      key,
      quote: {
        currency: "USD" as const,
        tariffVersion: "synthetic-quote",
        maximumCostMicrounits: 80_000_000
      },
      request: { ...request(hostedOperationId(condominiumId, hash)), payloadHash: hash }
    };
  };
  phase = "observe_and_replay";
  let calls = 0;
  const first = input();
  await controls.executeDocument(first, async () => {
    calls++;
    return "FICTÍCIO. Resultado privado";
  });
  await controls.executeDocument(first, async () => {
    calls++;
    return "must-not-run";
  });
  assert.equal(calls, 1);
  await controls.executeDocument(input(), async () => {
    calls++;
    return "FICTÍCIO";
  });
  assert.equal(calls, 2);
  assert.equal(
    Number(
      (
        await database.query(
          "SELECT sum(actual_cost) AS accounted FROM app.observed_operation_receipts WHERE state='completed'"
        )
      ).rows[0]?.accounted
    ),
    160_000_000
  );
  await assert.rejects(legacy.mutate("reserve", request(randomUUID(), legacyRevision)), {
    code: "limit"
  });
  phase = "authorization_before_replay";
  await database.query(
    "UPDATE app.memberships SET status='revoked',revoked_at=clock_timestamp() WHERE user_id=$1 AND condominium_id=$2",
    [userId, condominiumId]
  );
  await assert.rejects(
    controls.executeDocument(first, async () => {
      calls++;
      return "must-not-run";
    }),
    { code: "denied" }
  );
  assert.equal(calls, 2);
  await database.query(
    "UPDATE app.memberships SET status='active',revoked_at=NULL WHERE user_id=$1 AND condominium_id=$2",
    [userId, condominiumId]
  );
  await assert.rejects(
    controls.executeDocument(
      {
        ...first,
        request: { ...first.request, scope: { ...first.request.scope, userId: secondUser } }
      },
      async () => {
        calls++;
        return "must-not-run";
      }
    ),
    { code: "conflict" }
  );
  phase = "concurrent_claim";
  const race = input();
  let raced = 0;
  const outcomes = await Promise.allSettled(
    Array.from({ length: 4 }, () =>
      controls.executeDocument(race, async () => {
        raced++;
        await new Promise((resolve) => setTimeout(resolve, 50));
        return "FICTÍCIO. Concorrência";
      })
    )
  );
  assert.equal(raced, 1);
  assert.ok(outcomes.some((result) => result.status === "fulfilled"));
  phase = "unknown_no_resend";
  const unknown = input();
  let unknownCalls = 0;
  const uncertain = async () => {
    unknownCalls++;
    throw new Error("synthetic-transport-unknown");
  };
  await assert.rejects(controls.executeDocument(unknown, uncertain));
  await assert.rejects(controls.executeDocument(unknown, uncertain));
  assert.equal(unknownCalls, 1);
  assert.equal(
    (
      await database.query(
        "SELECT state FROM app.observed_operation_receipts WHERE operation_id=$1",
        [unknown.request.operationId]
      )
    ).rows[0]?.state,
    "unknown"
  );
  assert.equal(
    (
      await database.query(
        "SELECT record->>'status' AS status FROM app.observed_hosted_call_records WHERE request_hash=$1",
        [unknown.key.requestHash]
      )
    ).rows[0]?.status,
    "uncertain"
  );
  phase = "namespace_fences";
  await assert.rejects(
    ports.operationStore.mutate("reserve", { ...old, policyRevision: policy.revision })
  );
  await assert.rejects(
    ports.callLedger.reserve({ ...oldCall, policyRevision: policy.revision }, first.quote)
  );
  await assert.rejects(
    legacy.mutate("reserve", { ...first.request, policyRevision: legacyRevision })
  );
  await assert.rejects(
    database.query(
      "INSERT INTO app.hosted_call_records(condominium_id,request_hash,record) SELECT condominium_id,request_hash,record FROM app.observed_hosted_call_records WHERE request_hash=$1",
      [first.key.requestHash]
    )
  );
  const mixedId = randomUUID();
  const mixed = [
    { ...request(mixedId), maximumCostMicrounits: 1 },
    { ...request(mixedId, legacyRevision), maximumCostMicrounits: 1 }
  ];
  const mixedResults = await Promise.allSettled([
    ports.operationStore.mutate("reserve", mixed[0]!),
    legacy.mutate("reserve", mixed[1]!)
  ]);
  assert.equal(mixedResults.filter((result) => result.status === "fulfilled").length, 1);
  const orphanId = randomUUID();
  await database.query(
    "INSERT INTO app.operation_consumption_identities(scope_key,operation_id,namespace) VALUES($1,$2,'real-usd')",
    [`tenant:${condominiumId}`, orphanId]
  );
  await assert.rejects(ports.operationStore.mutate("reserve", request(orphanId)), {
    code: "unknown"
  });
  phase = "rls_and_privileges";
  const restricted = await pool.connect();
  try {
    await restricted.query("BEGIN");
    await restricted.query("SET LOCAL ROLE app_runtime");
    await assert.rejects(restricted.query("SELECT * FROM app.observed_operation_receipts"));
    await restricted.query("ROLLBACK");
    await restricted.query("BEGIN");
    await restricted.query("SET LOCAL ROLE app_observed_ai_executor");
    await restricted.query("SELECT set_config('app.condominium_id',$1,true)", [otherCondominium]);
    assert.equal(
      (await restricted.query("SELECT record FROM app.observed_hosted_call_records")).rows.length,
      0
    );
    await assert.rejects(restricted.query("SELECT * FROM app.operation_consumption_identities"));
    await restricted.query("ROLLBACK");
  } finally {
    restricted.release();
  }
  for (const role of ["app_runtime", "app_worker"])
    assert.equal(
      (
        await database.query(
          "SELECT pg_has_role($1::name,'app_observed_ai_executor'::name,'MEMBER') AS inherited",
          [role]
        )
      ).rows[0]?.inherited,
      false
    );
  const writeSyntheticPolicy = async (value: ObservedConsumptionPolicy) => {
    await database!.query(
      "UPDATE app.observed_consumption_policy SET enabled=$1,revision=$2,approval_reference=$3,allowed_user_ids=$4,scope_daily_operations=$5,global_daily_operations=$6,scope_concurrent=$7,global_concurrent=$8",
      [
        value.enabled,
        value.revision,
        value.approvalReference,
        value.allowedUserIds,
        value.scopeDailyOperations,
        value.globalDailyOperations,
        value.scopeConcurrent,
        value.globalConcurrent
      ]
    );
  };
  const changedPolicy = (overrides: Partial<typeof definition>) => {
    const value = { ...definition, ...overrides };
    return { ...value, revision: observedPolicyRevision(value) };
  };
  phase = "actual_revision_change_preserves_unknown";
  const revised = changedPolicy({ approvalReference: "synthetic-revision-2" });
  await writeSyntheticPolicy(revised);
  assert.equal(await ports.isCurrent(policy), false);
  await assert.rejects(ports.operationStore.mutate("reserve", request()), { code: "denied" });
  const revisedPorts = createPostgresObservedConsumption({
    policy: revised,
    operationPool: pool,
    hostedPool: pool,
    authorizeHostedCall: async () => true
  });
  assert.equal(await revisedPorts.isCurrent(revised), true);
  const revisedControls = createObservedConsumptionControls({
    policy: revised,
    ports: revisedPorts,
    authorize
  });
  await assert.rejects(
    revisedControls.executeDocument(
      {
        ...unknown,
        request: { ...unknown.request, policyRevision: revised.revision },
        key: { ...unknown.key, policyRevision: revised.revision }
      },
      uncertain
    ),
    { code: "conflict" }
  );
  await assert.rejects(
    revisedPorts.callLedger.reserve(
      { ...unknown.key, policyRevision: revised.revision },
      unknown.quote
    ),
    { code: "call_policy_conflict" }
  );
  assert.equal(unknownCalls, 1);
  assert.equal(
    (
      await database.query(
        "SELECT record->>'commitment' AS commitment FROM app.observed_hosted_call_records WHERE request_hash=$1",
        [unknown.key.requestHash]
      )
    ).rows[0]?.commitment,
    String(unknown.quote.maximumCostMicrounits)
  );
  phase = "sql_disabled_revision_quota_concurrency_allowlist";
  for (const [label, overrides, expected] of [
    ["disabled", { enabled: false }, "denied"],
    ["daily-quantity", { scopeDailyOperations: 1, globalDailyOperations: 1 }, "limit"],
    ["global-concurrency", { scopeConcurrent: 20, globalConcurrent: 1 }, "limit"],
    ["scope-concurrency", { scopeConcurrent: 1, globalConcurrent: 40 }, "limit"],
    ["outside-allowlist", { allowedUserIds: [secondUser] }, "denied"]
  ] as const) {
    phase = `sql_negative_${label}`;
    const current = changedPolicy(overrides);
    await writeSyntheticPolicy(current);
    const currentPorts = createPostgresObservedConsumption({
      policy: current,
      operationPool: pool,
      hostedPool: pool
    });
    await assert.rejects(
      currentPorts.operationStore.mutate("reserve", request(randomUUID(), current.revision)),
      { code: expected }
    );
  }
  await writeSyntheticPolicy(policy);
  assert.equal(await ports.isCurrent(policy), true);
  phase = "sql_advisor_cannot_author";
  await database.query(
    "UPDATE app.memberships SET role_key='advisor' WHERE user_id=$1 AND condominium_id=$2",
    [secondUser, condominiumId]
  );
  const advisor = request();
  await assert.rejects(
    ports.operationStore.mutate("reserve", {
      ...advisor,
      kind: "document_write",
      scope: { kind: "tenant", userId: secondUser, condominiumId, membershipRevision }
    }),
    { code: "denied" }
  );
  await database.query(
    "UPDATE app.memberships SET role_key='manager' WHERE user_id=$1 AND condominium_id=$2",
    [secondUser, condominiumId]
  );
  phase = "negative_policy";
  await database.query(
    "UPDATE app.observed_consumption_policy SET expires_at=clock_timestamp()-interval '1 second'"
  );
  assert.equal(await ports.isCurrent(policy), false);
  await assert.rejects(
    controls.executeDocument(first, async () => {
      calls++;
      return "must-not-run";
    })
  );
  assert.equal(calls, 2);
  if (includeLargeOriginals) {
    await checkLargeOriginals("large_originals_after_052");
    assert.equal(
      (await database.query("SELECT enabled FROM app.large_original_policy WHERE singleton"))
        .rows[0]?.enabled,
      false
    );
    assert.equal(
      (await database.query("SELECT count(*)::int AS count FROM app.large_original_authorizations"))
        .rows[0]?.count,
      0
    );
  }
  const result = {
    passed: true,
    confirmation,
    activationAuthorized: false,
    realDataUsed: false,
    externalAiCalls: 0,
    databaseName: name,
    databaseKeptInQuarantine: true,
    phase: "complete",
    combinedWithLargeOriginals: includeLargeOriginals,
    serverVersionMajor,
    serverVersionNumber,
    largeOriginalChecks,
    suiteInputs,
    ledgerPreservation,
    migrationInputs,
    cases: [
      "backfill-preserves-legacy",
      "no-policy-negative",
      "observe-above-arbitrary-100-usd",
      "conservative-accounting-not-bill",
      "replay",
      "revocation-before-replay",
      "owner-fingerprint",
      "concurrency-one-send",
      "unknown-no-resend",
      "actual-revision-change-does-not-resend-unknown",
      "sql-disabled",
      "sql-revision-mismatch",
      "sql-daily-quantity",
      "sql-global-and-scope-concurrency",
      "sql-outside-allowlist",
      "sql-advisor-cannot-author",
      "namespace-fences-both-directions",
      "mixed-namespace-race",
      "orphan-fence",
      "rls-no-content-leak",
      "policy-expiry"
    ]
  };
  await writeFile(join(directory, "result.json"), `${JSON.stringify(result, null, 2)}\n`, {
    flag: "wx"
  });
  process.stdout.write(
    "Ensaio PostgreSQL observável sintético concluído; ativação real permanece negada.\n"
  );
} catch {
  if (directory)
    await writeFile(
      join(directory, "result.json"),
      `${JSON.stringify({ passed: false, phase, activationAuthorized: false, confirmation }, null, 2)}\n`
    ).catch(() => undefined);
  process.stderr.write(
    `Ensaio observável negado ou incompleto na etapa ${phase}; nenhum destino real foi autorizado.\n`
  );
  process.exitCode = 1;
} finally {
  await pool?.end();
  await database?.end();
}
