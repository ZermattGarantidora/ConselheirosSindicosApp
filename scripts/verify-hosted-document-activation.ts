import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type Client, type PoolClient } from "pg";
import { createPostgresProcessingJobQueue } from "../apps/api/worker/postgres-processing-job-queue.js";
import { createPostgresPrivateDocumentStorage } from "../apps/api/documents/postgres-private-document-storage.js";
import { createHostedPostgresDocumentProcessor } from "../apps/api/worker/hosted-document-worker.js";
import { hostedDocumentPolicyConfiguration } from "../apps/api/security/hosted-document-policy.js";
import { persistentExecutionConfiguration } from "../apps/api/security/persistent-execution.js";
import { budgetDigest } from "../apps/api/security/operation-budget.js";
import {
  assertHostedDocumentWorkerDatabase,
  createPostgresHostedDocumentAuthorization
} from "../apps/api/security/postgres-hosted-document-authorization.js";
import {
  documentTestContent,
  documentTestHash,
  documentTestIds as ids,
  documentTestParentPolicy,
  documentTestPolicy,
  documentTestRequest
} from "../tests/fixtures/hosted-document-policy.js";
import { syntheticPhotoTranscript } from "../tests/fixtures/synthetic-document-photo.js";
import { join } from "node:path";
import {
  createSyntheticDataControls,
  maintenanceInventoryDigest
} from "../apps/api/security/synthetic-data-controls.js";
import {
  persistMaintenancePlan,
  type SyntheticMaintenancePolicy,
  type SyntheticMaintenancePlan
} from "../apps/api/security/synthetic-maintenance-plan.js";

/** Called only after the guarded wrapper creates its own loopback, disposable database. */
export async function verifyHostedDocumentActivation(
  database: Client,
  source: URL,
  step: (name: string) => void,
  directory: string
) {
  assert.equal(process.env.PILOT_RECOVERY_CONFIRMATION, "synthetic-local-only");
  assert.equal(source.hostname, "127.0.0.1");
  assert.match(source.pathname, /^\/alvitra_ops_source_[a-f0-9]{32}$/u);
  const parent = {
    ...documentTestParentPolicy,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString()
  };
  const policy = {
    ...documentTestPolicy,
    expiresAt: parent.expiresAt,
    operationPolicyRevision: budgetDigest(parent)
  };
  const environment = {
    ALVITRA_PERSISTENT_EXECUTION_POLICY: JSON.stringify(parent),
    ALVITRA_HOSTED_DOCUMENT_POLICY: JSON.stringify(policy),
    OPENAI_API_KEY: "synthetic-not-a-key",
    OPENAI_ANSWER_ENABLED: "true",
    GEMINI_ENABLED: "false",
    OPENAI_ANSWER_ROUTING: "single",
    OPENAI_ANSWER_MODEL: "gpt-6.1-sol"
  };
  const configuration = hostedDocumentPolicyConfiguration(
    environment,
    persistentExecutionConfiguration(environment)
  )!;
  const role = `alvitra_visual_${randomUUID().replaceAll("-", "")}`;
  // This password is a public synthetic fixture, valid only in the owned loopback container.
  await database.query(`CREATE ROLE ${role} LOGIN NOINHERIT PASSWORD 'synthetic-local-only'`);
  await database.query(`GRANT app_runtime,app_worker,app_ai_executor TO ${role}`);
  await database.query("INSERT INTO app.users(id,auth_subject,status) VALUES($1,$2,'active')", [
    ids.userId,
    `synthetic-document-${ids.userId}`
  ]);
  await database.query(
    "INSERT INTO app.condominiums(id,display_name,status) VALUES($1,'Condomínio inteiramente fictício','active')",
    [ids.condominiumId]
  );
  await database.query(
    "INSERT INTO app.memberships(condominium_id,id,user_id,role_key,status,valid_from,revision) VALUES($1,$2,$3,'manager','active',now()-interval '1 day','synthetic-membership')",
    [ids.condominiumId, randomUUID(), ids.userId]
  );
  const documentId = randomUUID(),
    objectId = randomUUID();
  await database.query(
    "INSERT INTO app.documents(condominium_id,id,title,document_type,status,created_by_user_id) VALUES($1,$2,'Convenção inteiramente fictícia','convention','active',$3)",
    [ids.condominiumId, documentId, ids.userId]
  );
  await database.query(
    "INSERT INTO app.storage_objects(condominium_id,id,object_kind,storage_key,content_sha256,size_bytes,media_type,created_by_user_id) VALUES($1,$2,'document_original',$3,$4,$5,'image/png',$6)",
    [
      ids.condominiumId,
      objectId,
      `synthetic/${objectId}`,
      documentTestHash,
      documentTestContent.length,
      ids.userId
    ]
  );
  await database.query(
    "INSERT INTO app.document_versions(condominium_id,id,document_id,version_number,storage_object_id,content_sha256,media_type,size_bytes,source_kind,uploaded_by_user_id) VALUES($1,$2,$3,1,$4,$5,'image/png',$6,'user_upload',$7)",
    [
      ids.condominiumId,
      ids.versionId,
      documentId,
      objectId,
      documentTestHash,
      documentTestContent.length,
      ids.userId
    ]
  );
  await database.query(
    "INSERT INTO app.document_original_contents(condominium_id,storage_object_id,content,created_by_user_id) VALUES($1,$2,$3,$4)",
    [ids.condominiumId, objectId, documentTestContent, ids.userId]
  );
  await database.query(
    "INSERT INTO app.document_version_states(condominium_id,document_version_id,processing_status,validity_status) VALUES($1,$2,'uploaded','confirmed')",
    [ids.condominiumId, ids.versionId]
  );
  await database.query(
    "INSERT INTO app.processing_jobs(condominium_id,id,document_version_id,job_type,status,max_attempts,idempotency_key) VALUES($1,$2,$3,'extract_text','queued',3,'synthetic-photo-activation')",
    [ids.condominiumId, ids.jobId, ids.versionId]
  );
  await database.query(
    "UPDATE app.operation_budget_policy SET enabled=true,revision=$1,currency='BRL',scope_daily_cost=100000000,global_daily_cost=100000000,scope_daily_operations=1000,global_daily_operations=1000,scope_concurrent=1,global_concurrent=2 WHERE singleton",
    [policy.operationPolicyRevision]
  );
  const restricted = new URL(source);
  restricted.username = role;
  restricted.password = "synthetic-local-only";
  const pool = new Pool({
    connectionString: restricted.toString(),
    max: 4,
    connectionTimeoutMillis: 5000
  });
  const ledgerPool = new Pool({
    connectionString: restricted.toString(),
    max: 2,
    connectionTimeoutMillis: 5000
  });
  try {
    step("preflight");
    await assertHostedDocumentWorkerDatabase(pool, configuration);
    step("claim");
    const job = await createPostgresProcessingJobQueue(pool).claimNext();
    assert.ok(job);
    assert.equal(job.jobId, ids.jobId);
    const authorization = createPostgresHostedDocumentAuthorization(pool, configuration, job);
    step("authorize");
    assert.equal((await authorization.authorize(documentTestRequest)).allowed, true);
    await database.query(
      "DELETE FROM app.document_original_contents WHERE condominium_id=$1 AND storage_object_id=$2",
      [ids.condominiumId, objectId]
    );
    assert.equal((await authorization.authorize(documentTestRequest)).allowed, false);

    await database.query(
      "INSERT INTO app.document_original_contents(condominium_id,storage_object_id,content,created_by_user_id) VALUES($1,$2,$3,$4)",
      [ids.condominiumId, objectId, documentTestContent, ids.userId]
    );
    await database.query(
      "UPDATE app.memberships SET status='revoked',revoked_at=now() WHERE condominium_id=$1",
      [ids.condominiumId]
    );
    assert.equal((await authorization.authorize(documentTestRequest)).allowed, false);
    await database.query(
      "UPDATE app.memberships SET status='active',revoked_at=NULL,revision='synthetic-membership-2' WHERE condominium_id=$1",
      [ids.condominiumId]
    );
    assert.equal(
      (await authorization.resolveScope(documentTestRequest)).membershipRevision,
      "synthetic-membership-2"
    );
    await database.query("UPDATE app.operation_budget_policy SET enabled=false WHERE singleton");
    assert.equal((await authorization.authorize(documentTestRequest)).allowed, false);
    await database.query("UPDATE app.operation_budget_policy SET enabled=true WHERE singleton");
    await database.query(
      "UPDATE app.processing_jobs SET lease_expires_at=now()-interval '1 second' WHERE id=$1",
      [ids.jobId]
    );
    assert.equal((await authorization.authorize(documentTestRequest)).allowed, false);
    await database.query(
      "UPDATE app.processing_jobs SET lease_expires_at=now()+interval '5 minutes' WHERE id=$1",
      [ids.jobId]
    );
    let fetchCount = 0,
      failOnce = true;
    step("persistence_failure");
    // Fail after the paid result is durable and before any page/chunk persistence can commit.
    const failingPool: Pick<Pool, "connect"> = {
      async connect() {
        const client = await pool.connect();
        return {
          query: async (...args: Parameters<PoolClient["query"]>) => {
            if (failOnce && String(args[0]).includes("DELETE FROM app.document_chunk_embeddings")) {
              failOnce = false;
              throw new Error("synthetic persistence failure");
            }
            return client.query(...args);
          },
          release: () => client.release()
        } as PoolClient;
      }
    };
    const processor = createHostedPostgresDocumentProcessor({
      pool: failingPool,
      ledgerPool,
      storage: createPostgresPrivateDocumentStorage(pool),
      configuration,
      apiKey: "synthetic-not-a-key",
      fetch: async (_url, init) => {
        fetchCount++;
        const request = JSON.parse(String(init?.body));
        assert.equal(request.model, "gpt-6-luna");
        assert.equal(request.store, false);
        assert.equal(request.service_tier, "default");
        assert.deepEqual(request.reasoning, { effort: "low" });
        assert.equal(request.max_output_tokens, 4000);
        return Response.json({
          status: "completed",
          output: [
            {
              type: "message",
              content: [
                {
                  type: "output_text",
                  text: JSON.stringify({
                    pages: [
                      { pageIndex: 0, extractedText: syntheticPhotoTranscript, qualityScore: 1 }
                    ]
                  })
                }
              ]
            }
          ]
        });
      }
    });
    await assert.rejects(processor.process(job), /synthetic persistence failure/u);
    assert.equal(fetchCount, 1);
    step("verify_pages");
    assert.equal(
      (await database.query("SELECT count(*)::int AS count FROM app.operation_budget_receipts"))
        .rows[0]?.count,
      1
    );
    step("replay");
    await processor.process(job);
    step("persisted");
    assert.equal(fetchCount, 1);
    const page = (
      await database.query(
        "SELECT page_number,extracted_text,extraction_method FROM app.document_pages WHERE document_version_id=$1",
        [ids.versionId]
      )
    ).rows;
    assert.deepEqual(page, [
      { page_number: 1, extracted_text: syntheticPhotoTranscript, extraction_method: "ocr" }
    ]);
    step("verify_ready");
    assert.equal(
      (
        await database.query(
          "SELECT processing_status FROM app.document_version_states WHERE document_version_id=$1",
          [ids.versionId]
        )
      ).rows[0]?.processing_status,
      "ready"
    );
    step("verify_receipts");
    assert.equal(
      (await database.query("SELECT count(*)::int AS count FROM app.operation_budget_receipts"))
        .rows[0]?.count,
      1
    );
    assert.equal(
      (
        await database.query(
          "SELECT count(*)::int AS count FROM app.hosted_call_records WHERE condominium_id=$1 AND record->>'status'='completed' AND record->>'currency'='BRL'",
          [ids.condominiumId]
        )
      ).rows[0]?.count,
      1
    );
    step("verify_completed_denied");
    assert.equal((await authorization.authorize(documentTestRequest)).allowed, false);
    step("reconcile_parent_revision");
    await database.query("UPDATE app.operation_budget_policy SET enabled=false WHERE singleton");
    await database.query(
      "UPDATE app.operation_budget_receipts SET state='unknown',output_hash=NULL,actual_cost=NULL WHERE condominium_id=$1",
      [ids.condominiumId]
    );
    const maintenancePolicy: SyntheticMaintenancePolicy = {
      dataPolicy: "synthetic-local-only",
      revision: budgetDigest("synthetic-document-reconciliation"),
      snapshotDigest: budgetDigest("synthetic-document-snapshot"),
      migrationDigest: await maintenanceInventoryDigest(database),
      userIds: [ids.userId],
      condominiumIds: (await database.query("SELECT id FROM app.condominiums")).rows.map(
        (r) => r.id
      ),
      documentVersionIds: [ids.versionId],
      allowedActions: ["reconcile_hosted_operation"]
    };
    const signingKey = new Uint8Array(32).fill(42);
    const controls = createSyntheticDataControls({
      connectionString: source.toString(),
      confirmation: "synthetic-local-only",
      policy: maintenancePolicy,
      key: signingKey,
      eligible: async () => true
    });
    try {
      const fence = await controls.captureFence();
      const call = fence.calls.find((c) => c.condominiumId === ids.condominiumId)!;
      const decision = {
        id: randomUUID(),
        action: "reconcile_hosted_operation" as const,
        userId: ids.userId,
        condominiumId: ids.condominiumId,
        requestHash: call.requestHash,
        policyRevision: configuration.revision,
        operationPolicyRevision: policy.operationPolicyRevision
      };
      const plan: SyntheticMaintenancePlan = {
        version: 1,
        policyDigest: budgetDigest(maintenancePolicy),
        snapshotDigest: maintenancePolicy.snapshotDigest,
        fence,
        decisions: [decision]
      };
      const wrong = {
        ...plan,
        decisions: [
          { ...decision, id: randomUUID(), operationPolicyRevision: budgetDigest("wrong-parent") }
        ]
      };
      const wrongPath = join(directory, "wrong-document-reconciliation.json");
      const wrongDigest = await persistMaintenancePlan(
        wrongPath,
        wrong,
        maintenancePolicy,
        signingKey
      );
      await assert.rejects(controls.applyPlan(wrongPath, wrongDigest));
      assert.equal(
        (
          await database.query(
            "SELECT state FROM app.operation_budget_receipts WHERE condominium_id=$1",
            [ids.condominiumId]
          )
        ).rows[0]?.state,
        "unknown"
      );
      const planPath = join(directory, "document-reconciliation.json");
      const planDigest = await persistMaintenancePlan(
        planPath,
        plan,
        maintenancePolicy,
        signingKey
      );
      assert.equal(
        (await controls.applyPlan(planPath, planDigest)).decisions[0]?.outcome,
        "completed"
      );
      assert.deepEqual(
        (
          await database.query(
            "SELECT state,actual_cost::int AS cost FROM app.operation_budget_receipts WHERE condominium_id=$1",
            [ids.condominiumId]
          )
        ).rows,
        [{ state: "completed", cost: 5_000_000 }]
      );
      assert.equal(fetchCount, 1);
    } finally {
      await controls.close();
    }
  } finally {
    await Promise.all([pool.end(), ledgerPool.end()]);
  }
}
