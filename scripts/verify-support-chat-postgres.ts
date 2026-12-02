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
  const legacySnapshot = join(directory, "legacy-migrations");
  await mkdir(snapshot);
  await mkdir(legacySnapshot);
  const inputs = [];
  for (const name of (await readdir(defaultMigrationsDirectory))
    .filter((n) => /^\d{3}_.+\.sql$/u.test(n))
    .sort()) {
    const bytes = await readFile(join(defaultMigrationsDirectory, name));
    inputs.push({ name, sha256: digest(bytes) });
    await writeFile(join(snapshot, name), bytes, { flag: "wx" });
    if (name < "050_") await writeFile(join(legacySnapshot, name), bytes, { flag: "wx" });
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
    await migrateDatabase(database, legacySnapshot);
    phase = "seed_synthetic_accounts";
    const user = randomUUID(),
      recipient = randomUUID(),
      other = randomUUID(),
      condominium = randomUUID(),
      second = randomUUID();
    const reviewers = [recipient, ...Array.from({ length: 5 }, () => randomUUID())];
    for (const id of [user, ...reviewers, other])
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
    phase = "legacy_migration_and_duplicate_rollback";
    const legacyThread = randomUUID(),
      duplicateThread = randomUUID();
    const legacyMessage = {
      id: randomUUID(),
      threadId: legacyThread,
      sender: "participant" as const,
      text: "FICTÍCIO. Mensagem anterior à equipe.",
      createdAt: new Date(Date.now() - 1000).toISOString()
    };
    for (const [id, recipientId] of [
      [legacyThread, recipient],
      [duplicateThread, other]
    ])
      await database.query(
        "INSERT INTO app.support_threads(id,participant_id,condominium_id,recipient_id,created_at) VALUES($1,$2,$3,$4,$5)",
        [id, user, condominium, recipientId, legacyMessage.createdAt]
      );
    await database.query(
      "INSERT INTO app.support_messages(id,thread_id,sender_id,sender,request_id,input_hash,body,created_at) VALUES($1,$2,$3,'participant',$4,$5,$6,$7)",
      [
        legacyMessage.id,
        legacyThread,
        user,
        randomUUID(),
        "a".repeat(64),
        legacyMessage.text,
        legacyMessage.createdAt
      ]
    );
    const teamMigration = await readFile(
      join(snapshot, "050_support_thread_recipients.sql"),
      "utf8"
    );
    await assert.rejects(() => database.query(teamMigration), { code: "23505" });
    await database.query("ROLLBACK");
    assert.equal(
      (await database.query("SELECT count(*)::int AS count FROM app.support_threads")).rows[0]
        ?.count,
      2
    );
    assert.equal(
      (await database.query("SELECT count(*)::int AS count FROM app.support_messages")).rows[0]
        ?.count,
      1
    );
    assert.equal(
      (await database.query("SELECT to_regclass('app.support_thread_recipients') AS relation"))
        .rows[0]?.relation,
      null
    );
    // Remove only the extra fixture deliberately created above, then exercise the successful upgrade.
    await database.query("DELETE FROM app.support_threads WHERE id=$1", [duplicateThread]);
    await migrateDatabase(database, snapshot);
    assert.equal(
      (await database.query("SELECT count(*)::int AS count FROM app.support_thread_recipients"))
        .rows[0]?.count,
      1
    );
    // Explicit operator grant for this synthetic legacy thread, never implicit replay redistribution.
    await database.query(
      "INSERT INTO app.support_thread_recipients(thread_id,recipient_user_id) SELECT $1,unnest($2::uuid[]) ON CONFLICT DO NOTHING",
      [legacyThread, reviewers]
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
      recipientIds: reviewers,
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
    await assertSupportChatReady(pool, reviewers);
    phase = "conversation_and_replay";
    const a = await context(user, condominium),
      body = { requestId: randomUUID(), text: "FICTÍCIO. Preciso de ajuda para abrir a fonte." };
    const first = await service.send(a, body);
    assert.equal(first.threadId, legacyThread);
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
    const responses = [response];
    for (const reviewer of reviewers.slice(1))
      responses.push(
        await service.reply(reviewer, first.threadId, {
          requestId: randomUUID(),
          text: "FICTÍCIO. Outra resposta da equipe."
        })
      );
    const expected = [legacyMessage, first, ...responses];
    assert.deepEqual(
      (
        await database.query(
          "SELECT sender_id FROM app.support_messages WHERE sender='support' ORDER BY sender_id"
        )
      ).rows.map((r) => r.sender_id),
      [...reviewers].sort()
    );
    await pool.end();
    pool = new Pool({
      connectionString: restricted.toString(),
      max: 4,
      connectionTimeoutMillis: 5000
    });
    // New pool and service share no application cache; membership repository below also uses it.
    const currentMemberships = createPostgresMembershipRepository(pool);
    const currentContext = (u: string, c: string) =>
      resolveAuthorizedCondominiumContext(currentMemberships, {
        userId: createUserId(u),
        condominiumId: createCondominiumId(c),
        now: new Date()
      });
    const currentOptions = {
      ...options,
      authorize: async (thread: { participantId: string; condominiumId: string }) => {
        await currentContext(thread.participantId, thread.condominiumId);
      }
    };
    service = createSupportChatService({
      ...currentOptions,
      store: createPostgresSupportChatStore(pool)
    });
    assert.deepEqual((await service.history(a)).items, expected);
    const reordered = createSupportChatService({
      ...currentOptions,
      recipientIds: [...reviewers].reverse(),
      store: createPostgresSupportChatStore(pool)
    });
    assert.deepEqual(await reordered.send(a, body), first);
    assert.deepEqual((await reordered.history(a)).items, expected);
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
      expected.length
    );
    for (const reviewer of reviewers) {
      assert.equal((await service.inbox(reviewer)).items.length, 1);
      assert.deepEqual((await service.review(reviewer, first.threadId)).items, expected);
      for (const table of ["conversation_entries", "documents"])
        assert.equal(
          (await sqlAs(reviewer, condominium, `SELECT * FROM app.${table}`)).rowCount,
          0
        );
    }
    const reduced = createSupportChatService({
      ...currentOptions,
      recipientIds: reviewers.slice(1),
      store: createPostgresSupportChatStore(pool)
    });
    await assert.rejects(() => reduced.review(recipient, first.threadId), { statusCode: 403 });
    assert.deepEqual((await reduced.review(reviewers[1]!, first.threadId)).items, expected);
    await database.query(
      "DELETE FROM app.support_thread_recipients WHERE thread_id=$1 AND recipient_user_id=$2",
      [first.threadId, recipient]
    );
    assert.equal(
      (
        await sqlAs(recipient, "", "SELECT * FROM app.support_messages WHERE thread_id=$1", [
          first.threadId
        ])
      ).rowCount,
      0
    );
    assert.equal(
      (
        await sqlAs(reviewers[1]!, "", "SELECT * FROM app.support_messages WHERE thread_id=$1", [
          first.threadId
        ])
      ).rowCount,
      expected.length
    );
    await database.query(
      "INSERT INTO app.support_thread_recipients(thread_id,recipient_user_id) VALUES($1,$2)",
      [first.threadId, recipient]
    );
    const bad = createSupportChatService({
      ...currentOptions,
      recipientIds: [...reviewers, "ffffffff-ffff-4fff-bfff-ffffffffffff"],
      store: createPostgresSupportChatStore(pool)
    });
    await assert.rejects(
      async () =>
        bad.send(await currentContext(user, second), {
          requestId: randomUUID(),
          text: "FICTÍCIO. Rollback do vínculo ausente."
        }),
      { statusCode: 503 }
    );
    assert.equal(
      (
        await database.query(
          "SELECT count(*)::int AS count FROM app.support_threads WHERE participant_id=$1 AND condominium_id=$2",
          [user, second]
        )
      ).rows[0]?.count,
      0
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
    phase = "administrator_deletion_preserves_shared_history";
    await database.query("DELETE FROM app.users WHERE id=$1", [recipient]);
    assert.equal(
      (
        await database.query(
          "SELECT count(*)::int AS count FROM app.support_messages WHERE thread_id=$1",
          [first.threadId]
        )
      ).rows[0]?.count,
      expected.length
    );
    assert.equal(
      (
        await database.query("SELECT recipient_id FROM app.support_threads WHERE id=$1", [
          first.threadId
        ])
      ).rows[0]?.recipient_id,
      null
    );
    await assert.rejects(() => assertSupportChatReady(pool!, reviewers));
    assert.deepEqual((await reduced.review(reviewers[1]!, first.threadId)).items, expected);
    const afterDeletion = await reduced.reply(reviewers[1]!, first.threadId, {
      requestId: randomUUID(),
      text: "FICTÍCIO. Atendimento continua após excluir o operador."
    });
    assert.equal(afterDeletion.sender, "support");
    assert.equal(
      (
        await sqlAs(recipient, "", "SELECT * FROM app.support_messages WHERE thread_id=$1", [
          first.threadId
        ])
      ).rowCount,
      0
    );
    assert.equal((await service.history(a)).items.length, expected.length + 1);
    phase = "revocation";
    await database.query(
      "UPDATE app.memberships SET status='revoked',revoked_at=now() WHERE user_id=$1 AND condominium_id=$2",
      [user, condominium]
    );
    await assert.rejects(() => service.history(a));
    await assert.rejects(() =>
      reduced.reply(reviewers[1]!, first.threadId, {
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
    assert.equal((await reduced.inbox(reviewers[1]!)).items.length, 20);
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
          administrativeReviewers: 6,
          sharedThreadAndActualAuthors: true,
          legacyIdPreserved: true,
          duplicateUpgradeRollback: true,
          recipientWriteAtomicity: true,
          operatorDeletionPreservesHistory: true,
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
