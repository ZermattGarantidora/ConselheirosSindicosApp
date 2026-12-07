import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Client } from "pg";
import { migrateDatabase, defaultMigrationsDirectory } from "./database-migrations.js";
import { serializeBudgetValue } from "../apps/api/security/operation-budget.js";

// This gate cannot run in the ordinary local environment. No .env loader or provider import.
const confirmation = "synthetic-ci-only";
const oldRevision = "a".repeat(64),
  nextRevision = "b".repeat(64),
  wrongRevision = "c".repeat(64);
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const allowedAdmin = "postgresql://postgres:synthetic-only@127.0.0.1:5432/postgres";
let phase = "guards";
let output: string | undefined;
let active: Client | undefined;
const cases: Array<{ name: string; passed: true; policyUpdates: number }> = [];
try {
  assert.deepEqual(process.argv.slice(2), ["--confirm-synthetic-ci"]);
  assert.equal(process.env.CI, "true");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.SYNTHETIC_WINDOW_RENEWAL_CONFIRMATION, confirmation);
  assert.equal(process.env.SYNTHETIC_WINDOW_RENEWAL_ADMIN_URL, allowedAdmin);
  const runId = randomUUID().replaceAll("-", "");
  output = resolve(".local/synthetic-window-renewal", runId);
  await mkdir(output, { recursive: true, mode: 0o700 });
  const migrationDirectory = join(output, "migrations");
  await mkdir(migrationDirectory);
  const inputs: Array<{ name: string; sha256: string }> = [];
  const files = (await readdir(defaultMigrationsDirectory))
    .filter((name) => /^\d{3}_.+\.sql$/u.test(name) && Number(name.slice(0, 3)) <= 50)
    .sort();
  assert.ok(files.some((name) => name.startsWith("050_")));
  for (const name of files) {
    const bytes = await readFile(join(defaultMigrationsDirectory, name));
    inputs.push({ name, sha256: hash(bytes) });
    await writeFile(join(migrationDirectory, name), bytes, { flag: "wx" });
  }
  const fixture = await readFile(
    new URL("../tests/fixtures/synthetic-window-renewal.sql", import.meta.url),
    "utf8"
  );
  phase = "verify_empty_ci_postgres17";
  active = new Client({ connectionString: allowedAdmin, connectionTimeoutMillis: 5000 });
  await active.connect();
  const metadata = (
    await active.query<{ database_name: string; version_num: string; version: string }>(
      "SELECT current_database() AS database_name,current_setting('server_version_num') AS version_num,current_setting('server_version') AS version"
    )
  ).rows[0]!;
  assert.equal(metadata.database_name, "postgres");
  const serverVersion = {
    major: Math.floor(Number(metadata.version_num) / 10000),
    version: metadata.version
  };
  assert.equal(serverVersion.major, 17);
  const initial = (
    await active.query<{ app: string | null; renewal: string | null; user_relations: string }>(
      "SELECT to_regnamespace('app')::text AS app,to_regnamespace('renewal_ci')::text AS renewal,(SELECT count(*)::text FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','S','v','m','f')) AS user_relations"
    )
  ).rows[0]!;
  assert.equal(initial.app, null);
  assert.equal(initial.renewal, null);
  assert.equal(initial.user_relations, "0");
  await active.query(
    "CREATE SCHEMA renewal_ci; CREATE TABLE renewal_ci.environment(run_id text PRIMARY KEY,purpose text,data_policy text)"
  );
  await active.query(
    "INSERT INTO renewal_ci.environment VALUES($1,'synthetic-window-renewal','synthetic-ci-only')",
    [runId]
  );
  phase = "migrate_up_to_050_only";
  await migrateDatabase(active, migrationDirectory);
  phase = "seed_public_fixtures";
  const seedPolicy = (client: Client) =>
    client.query(
      "INSERT INTO app.operation_budget_policy(singleton,enabled,revision,currency,scope_daily_cost,global_daily_cost,scope_daily_operations,global_daily_operations,scope_concurrent,global_concurrent) VALUES(true,true,$1,'BRL',100000000,100000000,1000,1000,1,2) ON CONFLICT(singleton) DO UPDATE SET enabled=EXCLUDED.enabled,revision=EXCLUDED.revision,currency=EXCLUDED.currency,scope_daily_cost=EXCLUDED.scope_daily_cost,global_daily_cost=EXCLUDED.global_daily_cost,scope_daily_operations=EXCLUDED.scope_daily_operations,global_daily_operations=EXCLUDED.global_daily_operations,scope_concurrent=EXCLUDED.scope_concurrent,global_concurrent=EXCLUDED.global_concurrent",
      [oldRevision]
    );
  await seedPolicy(active);
  // Public, deliberately fixed fixture UUIDs. No private IDs, manifests, source hashes or credentials.
  const actor = "00000000-0000-4000-8000-000000000001",
    condominium = "10000000-0000-4000-8000-000000000001";
  const statuses = ["reserved", "started", "unknown", "completed", "cancelled"];
  for (const [index, state] of statuses.entries()) {
    const id = `20000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
    const request = {
      scope: {
        kind: "tenant",
        userId: actor,
        condominiumId: condominium,
        membershipRevision: "public-synthetic-v1"
      },
      operationId: id,
      kind: "question",
      payloadHash: oldRevision,
      policyRevision: oldRevision,
      maximumCostMicrounits: 10
    };
    const requestText = serializeBudgetValue(request);
    await active.query(
      "INSERT INTO app.operation_budget_receipts(scope_key,operation_id,owner_user_id,condominium_id,request,fingerprint,state,day,created_at,updated_at,token_hash,output_hash,actual_cost,currency) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,'2026-12-03','2026-12-03T12:00:00Z','2026-12-03T12:00:00Z',$8,$9,$10,'BRL')",
      [
        `tenant:${condominium}`,
        id,
        actor,
        condominium,
        requestText,
        hash(requestText),
        state,
        ["reserved", "cancelled"].includes(state) ? null : wrongRevision,
        state === "completed" ? nextRevision : null,
        state === "completed" ? 5 : null
      ]
    );
  }
  await active.query(
    "UPDATE app.hosted_call_control SET last_seen_at=1796299200000 WHERE singleton"
  );
  await active.query(
    "INSERT INTO app.hosted_call_daily(period,currency,committed) VALUES('2026-12-03','BRL',30)"
  );
  for (const [index, status] of ["reserved", "dispatched", "uncertain"].entries()) {
    const requestHash = [oldRevision, nextRevision, wrongRevision][index]!;
    const record = {
      condominiumId: condominium,
      requestHash,
      policyRevision: oldRevision,
      documentVersionIds: [],
      owner: actor,
      status,
      period: "2026-12-03",
      currency: "BRL",
      tariffVersion: "public-synthetic-fixture",
      commitment: 10,
      leaseUntil: 1796299320000
    };
    await active.query(
      "INSERT INTO app.hosted_call_records(condominium_id,request_hash,record) VALUES($1,$2,$3::jsonb)",
      [condominium, requestHash, JSON.stringify(record)]
    );
  }
  const scenario = async (
    name: string,
    configure: (client: Client) => Promise<unknown>,
    expectFailure: boolean,
    forceFailure = false,
    retryLostAcknowledgement = false,
    mutateOtherField = false
  ) => {
    phase = name;
    assert.equal(
      (await active!.query("SELECT current_database() AS name")).rows[0]?.name,
      "postgres"
    );
    assert.deepEqual(
      (await active!.query("SELECT run_id,purpose,data_policy FROM renewal_ci.environment")).rows,
      [{ run_id: runId, purpose: "synthetic-window-renewal", data_policy: confirmation }]
    );
    // Re-seed only the owned fictitious policy and audit. Ledger/call rows are never reset.
    await active!.query(
      "DROP TRIGGER IF EXISTS synthetic_policy_audit ON app.operation_budget_policy; DROP TRIGGER IF EXISTS synthetic_policy_mutation ON app.operation_budget_policy"
    );
    await seedPolicy(active!);
    await configure(active!);
    await active!
      .query(`CREATE TABLE IF NOT EXISTS renewal_ci.policy_update_events(old_revision text,new_revision text);
      DELETE FROM renewal_ci.policy_update_events;
      CREATE OR REPLACE FUNCTION renewal_ci.audit_policy_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        INSERT INTO renewal_ci.policy_update_events VALUES(OLD.revision,NEW.revision);
        ${forceFailure ? "RAISE EXCEPTION 'synthetic_forced_failure';" : "RETURN NEW;"}
      END $$;
      CREATE TRIGGER synthetic_policy_audit AFTER UPDATE ON app.operation_budget_policy FOR EACH ROW EXECUTE FUNCTION renewal_ci.audit_policy_update()`);
    if (mutateOtherField)
      await active!
        .query(`CREATE OR REPLACE FUNCTION renewal_ci.mutate_policy_field() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      NEW.global_concurrent:=NEW.global_concurrent+1; RETURN NEW; END $$;
      CREATE TRIGGER synthetic_policy_mutation BEFORE UPDATE ON app.operation_budget_policy FOR EACH ROW EXECUTE FUNCTION renewal_ci.mutate_policy_field()`);
    const snapshot = async () =>
      (
        await active!.query(`SELECT jsonb_build_object(
      'policy',(SELECT jsonb_agg(to_jsonb(p) ORDER BY singleton) FROM app.operation_budget_policy p),
      'receipts',(SELECT jsonb_agg(to_jsonb(r) ORDER BY scope_key,operation_id) FROM app.operation_budget_receipts r),
      'control',(SELECT jsonb_agg(to_jsonb(c) ORDER BY singleton) FROM app.hosted_call_control c),
      'daily',(SELECT jsonb_agg(to_jsonb(d) ORDER BY period,currency) FROM app.hosted_call_daily d),
      'calls',(SELECT jsonb_agg(to_jsonb(h) ORDER BY condominium_id,request_hash) FROM app.hosted_call_records h)) AS state`)
      ).rows[0]!.state;
    const before = await snapshot();
    let failed = false;
    if (retryLostAcknowledgement) {
      await assert.rejects(
        async () => {
          await active!.query(fixture);
          throw new Error("synthetic_acknowledgement_lost_after_commit");
        },
        { message: "synthetic_acknowledgement_lost_after_commit" }
      );
    } else {
      try {
        await active!.query(fixture);
      } catch {
        failed = true;
        await active!.query("ROLLBACK");
      }
    }
    assert.equal(failed, expectFailure);
    const after = await snapshot();
    if (expectFailure) assert.deepEqual(after, before);
    else {
      const expected = structuredClone(before);
      assert.equal(expected.policy.length, 1);
      expected.policy[0].revision = nextRevision;
      assert.deepEqual(after, expected);
    }
    const updates = async () =>
      Number(
        (await active!.query("SELECT count(*) AS count FROM renewal_ci.policy_update_events"))
          .rows[0]?.count
      );
    assert.equal(await updates(), expectFailure ? 0 : 1);
    if (retryLostAcknowledgement) {
      // The first transaction committed but the caller discards the acknowledgement.
      // Retrying the original compare-and-set must fail, without a second UPDATE or history change.
      await assert.rejects(active!.query(fixture));
      await active!.query("ROLLBACK");
      assert.deepEqual(await snapshot(), after);
      assert.equal(await updates(), 1);
    }
    cases.push({ name, passed: true, policyUpdates: await updates() });
  };
  await scenario("only_revision_changes", async () => undefined, false);
  await scenario(
    "wrong_previous_hash",
    (client) => client.query("UPDATE app.operation_budget_policy SET revision=$1", [wrongRevision]),
    true
  );
  await scenario(
    "disabled_policy",
    (client) => client.query("UPDATE app.operation_budget_policy SET enabled=false"),
    true
  );
  await scenario(
    "wrong_currency",
    (client) => client.query("UPDATE app.operation_budget_policy SET currency='USD'"),
    true
  );
  await scenario(
    "wrong_existing_cap",
    (client) => client.query("UPDATE app.operation_budget_policy SET global_daily_cost=99999999"),
    true
  );
  for (const [name, field, value] of [
    ["wrong_existing_scope_cap", "scope_daily_cost", 99999999],
    ["wrong_scope_operations", "scope_daily_operations", 999],
    ["wrong_global_operations", "global_daily_operations", 999],
    ["wrong_scope_concurrency", "scope_concurrent", 2],
    ["wrong_global_concurrency", "global_concurrent", 3]
  ] as const)
    await scenario(
      name,
      (client) => client.query(`UPDATE app.operation_budget_policy SET ${field}=$1`, [value]),
      true
    );
  await scenario(
    "missing_policy",
    (client) => client.query("DELETE FROM app.operation_budget_policy"),
    true
  );
  await scenario("failure_after_update_rolls_back_everything", async () => undefined, true, true);
  await scenario(
    "unexpected_other_field_rolls_back_everything",
    async () => undefined,
    true,
    false,
    false,
    true
  );
  await scenario(
    "lost_acknowledgement_retry_does_not_apply_twice",
    async () => undefined,
    false,
    false,
    true
  );
  await writeFile(
    join(output, "result.json"),
    `${JSON.stringify({ passed: true, confirmation, activationAuthorized: false, renewalAuthorized: false, externalAiCalls: 0, externalDatabaseUsed: false, productMigrationsAdded: false, maximumMigration: 50, publicRevisionsOnly: ["a", "b", "c"], database: "postgres", initiallyEmpty: true, serverVersion, policyAndAuditReseededBetweenCases: true, ledgerRowsResetBetweenCases: false, fixtureSha256: hash(fixture), migrationInputs: inputs, cases }, null, 2)}\n`,
    { flag: "wx" }
  );
  process.stdout.write(
    "Gate sintético de renovação v1 concluído; nenhuma renovação operacional foi autorizada.\n"
  );
} catch {
  if (output)
    await writeFile(
      join(output, "result.json"),
      `${JSON.stringify({ passed: false, phase, confirmation, activationAuthorized: false, renewalAuthorized: false }, null, 2)}\n`
    ).catch(() => undefined);
  process.stderr.write(
    "Gate sintético de renovação v1 recusado ou incompleto; nenhuma configuração operacional foi alterada.\n"
  );
  process.exitCode = 1;
} finally {
  await active?.end().catch(() => undefined);
}
