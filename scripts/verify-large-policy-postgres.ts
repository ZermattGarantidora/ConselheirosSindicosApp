import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { createCondominiumId } from "../apps/api/core/condominium-scope.js";
import {
  createUserId,
  type AuthorizedCondominiumContext
} from "../apps/api/identity/authorized-condominium-context.js";
import { createPostgresLargeOriginalPolicyRepository } from "../apps/api/documents/postgres-large-original-policy.js";
import { createLargeDocumentUploadController } from "../apps/api/documents/large-document-upload.js";
import { largePolicyPostgresTestConfiguration } from "./large-policy-postgres-guard.js";

const configuration = largePolicyPostgresTestConfiguration(process.argv.slice(2), process.env);
const pool = new Pool(configuration);
const actor = "33333333-3333-4333-8333-333333333333";
const tenant = "11111111-1111-4111-8111-111111111111";
const subject = "synthetic-large-policy-reader";
let initialized = false;
try {
  const guard = await pool.query(`SELECT current_database() AS database,
    current_setting('server_version_num')::integer AS version,
    current_setting('alvitra.synthetic_confirmation', true) AS confirmation,
    (SELECT synthetic FROM public.large_original_test_guard) AS marked`);
  assert.equal(guard.rows[0]?.database, configuration.database);
  assert.equal(Math.floor(Number(guard.rows[0]?.version) / 10000), 17);
  assert.equal(guard.rows[0]?.confirmation, "synthetic-ci-only");
  assert.equal(guard.rows[0]?.marked, true);
  assert.equal(
    Number(
      (await pool.query("SELECT count(*) AS count FROM app.large_original_authorizations")).rows[0]
        ?.count
    ),
    0
  );
  await pool.query("INSERT INTO app.users (id, auth_subject, status) VALUES ($1, $2, 'active')", [
    actor,
    subject
  ]);
  await pool.query(
    "INSERT INTO app.condominiums (id, display_name, status) VALUES ($1, 'Condomínio fictício do leitor', 'active')",
    [tenant]
  );
  await pool.query(
    `INSERT INTO app.memberships (condominium_id,id,user_id,role_key,status,valid_from,revision)
    VALUES ($1,'77777777-7777-4777-8777-777777777777',$2,'manager','active',now()-interval '1 day','synthetic-only')`,
    [tenant, actor]
  );
  await pool.query(`UPDATE app.large_original_policy SET enabled=true,
    admission_mode='authorized_member', approval_reference='synthetic-ci-only' WHERE singleton`);
  initialized = true;
  const context: AuthorizedCondominiumContext = {
    condominiumId: createCondominiumId(tenant),
    userId: createUserId(actor),
    membershipRevision: "synthetic-only",
    roleKey: "manager",
    permissions: ["document:read", "document:upload"]
  };
  const repository = createPostgresLargeOriginalPolicyRepository(pool);
  const policy = await repository.read(context);
  assert.equal(policy.enabled, true);
  assert.equal(policy.admissionMode, "authorized_member");
  assert.equal(policy.maximumBytes, 167772160);
  assert.deepEqual(policy.originals, []);
  assert.deepEqual(await repository.read({ ...context, userId: createUserId(subject) }), policy);
  const controller = createLargeDocumentUploadController({
    enabled: true,
    stagingRoot: join(tmpdir(), "synthetic-large-policy-reader"),
    maximumResidentBytes: 1610612736,
    policy: repository
  });
  assert.equal((await controller.capabilities(context, true)).maximumPdfBytes, 167772160);
  await pool.query("UPDATE app.large_original_policy SET enabled=false WHERE singleton");
  assert.equal((await controller.capabilities(context, true)).maximumPdfBytes, 26214400);
  console.log(
    JSON.stringify({
      status: "passed",
      cases: 4,
      reader: "postgres-real",
      providerCalls: 0,
      originalUploads: 0
    })
  );
} finally {
  if (initialized)
    await pool.query(
      "UPDATE app.large_original_policy SET enabled=false, admission_mode='exact_original', approval_reference=NULL WHERE singleton"
    );
  await pool.end();
}
