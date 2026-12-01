import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Client, Pool } from "pg";
import { defaultMigrationsDirectory, migrateDatabase } from "./database-migrations.js";
import { localRecoveryConnection, postgresRecoveryCommand } from "./pilot-recovery.js";
import { createDockerRecoveryRunner } from "./pilot-recovery-docker.js";
import { createPostgresSupportChatStore } from "../apps/api/support/postgres-support-chat.js";
import { createSupportChatService } from "../apps/api/support/support-chat.js";
import { assertSupportChatReady } from "../apps/api/support/support-startup.js";
import { createPostgresMembershipRepository } from "../apps/api/identity/postgres-identity-repository.js";
import {
  resolveAuthorizedCondominiumContext,
  createUserId
} from "../apps/api/identity/authorized-condominium-context.js";
import { createCondominiumId } from "../apps/api/core/condominium-scope.js";

let phase = "guards";
const runId = randomUUID().replaceAll("-", ""),
  directory = resolve(".local/pilot-operations", runId);
const digest = (input: Buffer) => createHash("sha256").update(input).digest("hex");
try {
  assert.equal(process.argv.length, 2);
  assert.equal(process.env.PILOT_RECOVERY_CONFIRMATION, "synthetic-local-only");
  const adminUrl = new URL(process.env.PILOT_RECOVERY_ADMIN_URL ?? "");
  assert.equal(adminUrl.pathname, "/postgres");
  assert.equal(adminUrl.hostname, "127.0.0.1");
  assert.equal(decodeURIComponent(adminUrl.username), "postgres");
  const source = new URL(adminUrl);
  source.pathname = `/alvitra_ops_source_${runId}`;
  localRecoveryConnection(source.toString(), "source", "synthetic-local-only");
  const runner = await createDockerRecoveryRunner({
    containerName: process.env.PILOT_RECOVERY_DOCKER_CONTAINER ?? "",
    outputDirectory: resolve(".local/pilot-operations")
  });
  await runner(postgresRecoveryCommand("pg_dump", source, ["--version"]));
  await mkdir(directory, { recursive: true });
  const snapshot = join(directory, "migrations");
  await mkdir(snapshot);
  const inputs = [];
  for (const name of (await readdir(defaultMigrationsDirectory))
    .filter((n) => /^\d{3}_.+\.sql$/u.test(n))
    .sort()) {
    const bytes = await readFile(join(defaultMigrationsDirectory, name));
    inputs.push({ name, sha256: digest(bytes) });
    await writeFile(join(snapshot, name), bytes, { flag: "wx" });
  }
  phase = "create_owned_database";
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
  let pool: Pool | undefined;
  try {
    await database.connect();
    assert.equal(
      (await database.query("SELECT current_database() AS name")).rows[0]?.name,
      source.pathname.slice(1)
    );
    await database.query(
      "CREATE SCHEMA ops_control; CREATE TABLE ops_control.environment(purpose text,data_policy text); INSERT INTO ops_control.environment VALUES('source','synthetic-local-only')"
    );
    phase = "migrate";
    await migrateDatabase(database, snapshot);
    phase = "seed_synthetic_accounts";
    const user = randomUUID(),
      recipient = randomUUID(),
      other = randomUUID(),
      condominium = randomUUID(),
      second = randomUUID();
    for (const id of [user, recipient, other])
      await database.query("INSERT INTO app.users(id,auth_subject,status) VALUES($1,$2,'active')", [
        id,
        id
      ]);
    for (const id of [condominium, second])
      await database.query(
        "INSERT INTO app.condominiums(id,display_name,status) VALUES($1,'FICTÍCIO. Suporte local','active')",
        [id]
      );
    for (const [u, c] of [
      [user, condominium],
      [other, second]
    ])
      await database.query(
        "INSERT INTO app.memberships(id,user_id,condominium_id,role_key,status,valid_from,revision) VALUES($1,$2,$3,'manager','active',now()-interval '1 hour','synthetic-support')",
        [randomUUID(), u, c]
      );
    const role = `support_test_${runId}`;
    await database.query(`CREATE ROLE ${role} LOGIN NOINHERIT PASSWORD 'synthetic-local-only'`);
    await database.query(`GRANT app_runtime TO ${role}`);
    const restricted = new URL(source);
    restricted.username = role;
    restricted.password = "synthetic-local-only";
    pool = new Pool({
      connectionString: restricted.toString(),
      max: 4,
      connectionTimeoutMillis: 5000
    });
    const memberships = createPostgresMembershipRepository(pool);
    const context = (u: string, c: string) =>
      resolveAuthorizedCondominiumContext(memberships, {
        userId: createUserId(u),
        condominiumId: createCondominiumId(c),
        now: new Date()
      });
    const cohortPlan = Array.from({ length: 20 }, () => ({
      userId: randomUUID(),
      condominiumId: randomUUID()
    }));
    const options = {
      recipientId: recipient,
      policy: {
        dataPolicyRevision: "synthetic-only" as const,
        allowedUserIds: [user, ...cohortPlan.map((c) => c.userId)],
        expiresAt: new Date(Date.now() + 3600000).toISOString()
      },
      now: () => new Date(),
      authorize: async (thread: { participantId: string; condominiumId: string }) => {
        await context(thread.participantId, thread.condominiumId);
      }
    };
    let service = createSupportChatService({
      ...options,
      store: createPostgresSupportChatStore(pool)
    });
    phase = "restricted_startup";
    await assertSupportChatReady(pool, recipient);
    phase = "conversation_and_replay";
    const a = await context(user, condominium),
      body = { requestId: randomUUID(), text: "FICTÍCIO. Preciso de ajuda para abrir a fonte." };
    const first = await service.send(a, body);
    assert.deepEqual(await service.send(a, body), first);
    await database.query(
      "INSERT INTO app.memberships(id,user_id,condominium_id,role_key,status,valid_from,revision) VALUES($1,$2,$3,'manager','active',now()-interval '1 hour','synthetic-support')",
      [randomUUID(), user, second]
    );
    await assert.rejects(async () => service.send(await context(user, second), body), {
      statusCode: 409
    });
    await assert.rejects(() => service.send(a, { ...body, text: "FICTÍCIO. Outra mensagem." }), {
      statusCode: 409
    });
    assert.equal((await service.inbox(recipient)).items.length, 1);
    const response = await service.reply(recipient, first.threadId, {
      requestId: randomUUID(),
      text: "FICTÍCIO. Confira o formato e tente abrir o original."
    });
    assert.equal(response.sender, "support");
    await pool.end();
    pool = new Pool({
      connectionString: restricted.toString(),
      max: 4,
      connectionTimeoutMillis: 5000
    });
    service = createSupportChatService({ ...options, store: createPostgresSupportChatStore(pool) });
    // New pool and service share no application cache; membership repository below also uses it.
    const currentMemberships = createPostgresMembershipRepository(pool);
    const currentContext = (u: string, c: string) =>
      resolveAuthorizedCondominiumContext(currentMemberships, {
        userId: createUserId(u),
        condominiumId: createCondominiumId(c),
        now: new Date()
      });
    service = createSupportChatService({
      ...options,
      store: createPostgresSupportChatStore(pool),
      authorize: async (thread) => {
        await currentContext(thread.participantId, thread.condominiumId);
      }
    });
    assert.deepEqual((await service.history(a)).items, [first, response]);
    const sqlAs = async (actor: string, condo: string, sql: string, values: unknown[] = []) => {
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL ROLE app_runtime");
        await client.query(
          "SELECT set_config('app.user_id',$1,true),set_config('app.condominium_id',$2,true)",
          [actor, condo]
        );
        const result = await client.query(sql, values);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    };
    phase = "raw_rls";
    assert.equal(
      (
        await sqlAs(other, second, "SELECT * FROM app.support_messages WHERE thread_id=$1", [
          first.threadId
        ])
      ).rowCount,
      0
    );
    assert.equal(
      (
        await sqlAs(user, second, "SELECT * FROM app.support_messages WHERE thread_id=$1", [
          first.threadId
        ])
      ).rowCount,
      0
    );
    assert.equal(
      (
        await sqlAs(recipient, "", "SELECT * FROM app.support_messages WHERE thread_id=$1", [
          first.threadId
        ])
      ).rowCount,
      2
    );
    await assert.rejects(
      () =>
        sqlAs(
          other,
          second,
          "INSERT INTO app.support_messages(id,thread_id,sender_id,sender,request_id,input_hash,body,created_at) VALUES($1,$2,$3,'support',$4,$5,'FICTÍCIO. Forjado',now())",
          [randomUUID(), first.threadId, other, randomUUID(), "a".repeat(64)]
        ),
      { code: "42501" }
    );
    const noGrant = await database.query(
      "SELECT has_table_privilege('app_runtime','app.support_messages','UPDATE') AS update, has_table_privilege('app_runtime','app.support_messages','DELETE') AS delete, has_table_privilege('app_worker','app.support_messages','SELECT') AS worker"
    );
    assert.deepEqual(noGrant.rows[0], { update: false, delete: false, worker: false });
    phase = "twenty_synthetic_support_accounts";
    const cohort = [];
    for (let i = 0; i < 20; i++) {
      const u = cohortPlan[i]!.userId,
        c = cohortPlan[i]!.condominiumId;
      await database.query("INSERT INTO app.users(id,auth_subject,status) VALUES($1,$2,'active')", [
        u,
        u
      ]);
      await database.query(
        "INSERT INTO app.condominiums(id,display_name,status) VALUES($1,'FICTÍCIO. Coorte local','active')",
        [c]
      );
      await database.query(
        "INSERT INTO app.memberships(id,user_id,condominium_id,role_key,status,valid_from,revision) VALUES($1,$2,$3,'manager','active',now()-interval '1 hour','synthetic-support')",
        [randomUUID(), u, c]
      );
      cohort.push(await currentContext(u, c));
    }
    const started = performance.now();
    const sent = await Promise.all(
      cohort.map((c) =>
        service.send(c, {
          requestId: randomUUID(),
          text: "FICTÍCIO. Mensagem da coorte sintética local."
        })
      )
    );
    const elapsedMs = Math.round(performance.now() - started);
    assert.equal(new Set(sent.map((m) => m.threadId)).size, 20);
    for (let i = 0; i < cohort.length; i++) {
      const c = cohort[i]!;
      assert.equal((await service.history(c)).items.length, 1);
      assert.equal(
        (
          await sqlAs(
            c.userId,
            c.condominiumId,
            "SELECT * FROM app.support_messages WHERE thread_id=$1",
            [sent[(i + 1) % sent.length]!.threadId]
          )
        ).rowCount,
        0
      );
    }
    assert.equal((await service.inbox(recipient)).items.length, 21);
    phase = "revocation";
    await database.query(
      "UPDATE app.memberships SET status='revoked',revoked_at=now() WHERE user_id=$1 AND condominium_id=$2",
      [user, condominium]
    );
    await assert.rejects(() => service.history(a));
    await assert.rejects(() =>
      service.reply(recipient, first.threadId, {
        requestId: randomUUID(),
        text: "FICTÍCIO. Bloqueado."
      })
    );
    assert.equal(
      (
        await sqlAs(recipient, "", "SELECT * FROM app.support_messages WHERE thread_id=$1", [
          first.threadId
        ])
      ).rowCount,
      0
    );
    assert.equal((await service.inbox(recipient)).items.length, 20);
    assert.equal(
      (await database.query("SELECT count(*)::int AS count FROM app.operation_budget_receipts"))
        .rows[0]?.count,
      0
    );
    for (const input of inputs)
      assert.equal(
        digest(await readFile(join(defaultMigrationsDirectory, input.name))),
        input.sha256
      );
    await writeFile(
      join(directory, "result.json"),
      JSON.stringify(
        {
          passed: true,
          suite: "support",
          providerCalls: 0,
          activationAuthorized: false,
          buildAndReportsExclusive: true,
          databaseName: source.pathname.slice(1),
          migrationInputs: inputs,
          restrictedRuntime: true,
          rlsAndRevocation: true,
          replay: true,
          newPoolRecovery: true,
          syntheticSupportAccounts: 20,
          localConcurrentSendElapsedMs: elapsedMs,
          hostedCapacityProven: false,
          restartAndRestoreProven: false
        },
        null,
        2
      )
    );
  } finally {
    await pool?.end();
    await database.end();
  }
  console.log(
    JSON.stringify({ code: "pilot_local_integration_passed", reportDirectory: directory })
  );
} catch (error) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  console.error(
    JSON.stringify({
      code: "pilot_support_postgres_failed",
      phase,
      sqlState: /^[0-9A-Z]{5}$/u.test(code) ? code : null,
      providerCalls: 0,
      activationAuthorized: false
    })
  );
  process.exitCode = 1;
}
