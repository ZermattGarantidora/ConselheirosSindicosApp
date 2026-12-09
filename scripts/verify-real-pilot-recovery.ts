import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { lstat, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Client, Pool } from "pg";
import type { ApiOperation } from "../apps/api/app/operation-control.js";
import { budgetDigest } from "../apps/api/security/operation-budget.js";
import { parseRealPilotFile } from "../apps/api/security/real-pilot-configuration.js";
import {
  assertRealPilotReady,
  createRealPilotApiOperationControl,
  createRealPilotAuthorization
} from "../apps/api/security/real-pilot-authorization.js";
import {
  assertRecoveryInventory,
  captureRecoveryInventory,
  type RecoveryInventory
} from "./pilot-recovery.js";
import {
  assertConsumptionLedgersPreserved,
  captureConsumptionLedgers,
  type ConsumptionLedgerFingerprint
} from "./sql-consumption-preservation.js";
import {
  assertPopulatedPilotLedgers,
  parseRealPilotRecovery,
  summarizeRecoveryInventoryDifference,
  normalizeKnownRecoveryCheck,
  allowedUsersCheckPredicate
} from "./real-pilot-recovery-contract.js";

let phase = "guards";
const clients: Client[] = [];
let pool: Pool | undefined;
try {
  const admission = parseRealPilotRecovery(process.argv.slice(2), process.env);
  const output = resolve(".local/real-pilot", admission.sourceDatabase);
  const inputFile = join(output, "recovery-input.json");
  const stat = await lstat(inputFile);
  assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.size <= 10 * 1024 * 1024);
  const input = JSON.parse(await readFile(inputFile, "utf8")) as {
    version: number;
    purpose: string;
    sourceDatabase: string;
    fixtureFile: unknown;
    inventory: RecoveryInventory;
    ledgers: ConsumptionLedgerFingerprint[];
    completedOperation: Omit<ApiOperation, "revalidate">;
    unknownOperation: Omit<ApiOperation, "revalidate">;
  };
  assert.equal(input.version, 1);
  assert.equal(input.purpose, "synthetic-real-pilot-recovery");
  assert.equal(input.sourceDatabase, admission.sourceDatabase);
  assertPopulatedPilotLedgers(input.ledgers, true);
  const { configuration } = parseRealPilotFile(JSON.stringify(input.fixtureFile), {
    OPENAI_API_KEY: "synthetic-not-a-key",
    OPENAI_ANSWER_ROUTING: "single"
  });
  const connect = async (name: string) => {
    const url = new URL(admission.adminUrl);
    url.pathname = `/${name}`;
    const client = new Client({ connectionString: url.toString(), connectionTimeoutMillis: 5000 });
    clients.push(client);
    await client.connect();
    assert.equal((await client.query("SELECT current_database() AS name")).rows[0]?.name, name);
    assert.equal(
      Math.floor(
        Number((await client.query("SHOW server_version_num")).rows[0]?.server_version_num) / 10000
      ),
      17
    );
    return { client, url };
  };
  if (admission.stage === "--prepare") {
    phase = "validate_owned_source";
    const source = await connect(admission.sourceDatabase);
    assert.deepEqual(
      (await source.client.query("SELECT purpose FROM real_pilot_control.marker")).rows,
      [{ purpose: "synthetic-real-pilot-only" }]
    );
    phase = "create_new_restore_database";
    const admin = await connect("postgres");
    // Existing target fails. No IF NOT EXISTS, DROP, TRUNCATE or replacement.
    await admin.client.query(`CREATE DATABASE "${admission.restoreDatabase}"`);
    const restored = await connect(admission.restoreDatabase);
    await restored.client.query(
      "CREATE EXTENSION vector; CREATE SCHEMA real_pilot_control; CREATE TABLE real_pilot_control.marker(purpose text); INSERT INTO real_pilot_control.marker VALUES('synthetic-real-pilot-restore-only')"
    );
    await writeFile(
      join(output, "restore-target.json"),
      JSON.stringify({
        source: admission.sourceDatabase,
        target: admission.restoreDatabase,
        activationAuthorized: false
      }),
      { flag: "wx" }
    );
    process.stdout.write(
      JSON.stringify({
        prepared: true,
        source: admission.sourceDatabase,
        target: admission.restoreDatabase,
        activationAuthorized: false
      }) + "\n"
    );
  } else {
    phase = "validate_new_restore_marker";
    const receipt = JSON.parse(await readFile(join(output, "restore-target.json"), "utf8"));
    assert.deepEqual(receipt, {
      source: admission.sourceDatabase,
      target: admission.restoreDatabase,
      activationAuthorized: false
    });
    const restored = await connect(admission.restoreDatabase);
    assert.deepEqual(
      (await restored.client.query("SELECT purpose FROM real_pilot_control.marker")).rows,
      [{ purpose: "synthetic-real-pilot-restore-only" }]
    );
    phase = "compare_complete_restored_inventory";
    await restored.client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    try {
      const actual = await captureRecoveryInventory(restored.client);
      const source = await connect(admission.sourceDatabase);
      assert.deepEqual(
        (await source.client.query("SELECT purpose FROM real_pilot_control.marker")).rows,
        [{ purpose: "synthetic-real-pilot-only" }]
      );
      const cases: [(string | null)[] | null, boolean | null][] = [
        [[], false],
        [[configuration.capabilities.allowedUserIds[0]!], true],
        [Array.from({ length: 100 }, () => configuration.capabilities.allowedUserIds[0]!), true],
        [Array.from({ length: 101 }, () => configuration.capabilities.allowedUserIds[0]!), false],
        [[configuration.capabilities.allowedUserIds[0]!, null], false],
        [null, null]
      ];
      // Both predicates come only from the two exact recognized schema definitions.
      for (const [client, inventory] of [
        [source.client, input.inventory],
        [restored.client, actual]
      ] as const) {
        const predicate = allowedUsersCheckPredicate(inventory);
        const live = (
          await client.query(
            "SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='app.observed_consumption_policy'::regclass AND conname='observed_consumption_policy_allowed_user_ids_check'"
          )
        ).rows;
        assert.equal(live.length, 1);
        assert.equal(live[0]?.definition, `CHECK (${predicate})`);
        for (const [value, expected] of cases) {
          const result = await client.query(
            `SELECT (${predicate}) AS accepted FROM (SELECT $1::uuid[] AS allowed_user_ids) probe`,
            [value]
          );
          assert.equal(result.rows[0]?.accepted, expected);
        }
      }
      const expectedInventory = normalizeKnownRecoveryCheck(input.inventory);
      const actualInventory = normalizeKnownRecoveryCheck(actual);
      const difference = summarizeRecoveryInventoryDifference(expectedInventory, actualInventory);
      if (!difference.rawEqual)
        process.stderr.write(`Recovery inventory mismatch: ${JSON.stringify(difference)}\n`);
      // Definitions below are repository schema metadata in a fresh synthetic
      // database. Never emit table rows, policies, fixture configuration or dump bytes.
      if (!difference.rawEqual) {
        for (let index = 0; index < input.inventory.catalog.length; index++) {
          const left = input.inventory.catalog[index] as {
            kind?: string;
            identity?: string;
            definition?: { definition?: string };
          };
          const right = actual.catalog[index] as typeof left;
          const a = left?.definition?.definition,
            b = right?.definition?.definition;
          if (typeof a !== "string" || typeof b !== "string" || a === b) continue;
          let first = 0;
          while (first < Math.min(a.length, b.length) && a[first] === b[first]) first++;
          process.stderr.write(
            "Recovery schema metadata difference: " +
              JSON.stringify({
                index,
                kind: left.kind,
                identity: left.identity,
                expectedLength: a.length,
                actualLength: b.length,
                firstMismatch: first,
                expectedFragment: a.slice(Math.max(0, first - 45), first + 160),
                actualFragment: b.slice(Math.max(0, first - 45), first + 160)
              }) +
              "\n"
          );
        }
      }
      assertRecoveryInventory(expectedInventory, actualInventory);
      await restored.client.query("COMMIT");
    } catch (error) {
      await restored.client.query("ROLLBACK");
      throw error;
    }
    assertConsumptionLedgersPreserved(
      input.ledgers,
      await captureConsumptionLedgers(restored.client, true)
    );
    pool = new Pool({
      connectionString: restored.url.toString(),
      max: 4,
      connectionTimeoutMillis: 5000
    });
    await assertRealPilotReady({ pool, configuration });
    const control = createRealPilotApiOperationControl({ pool, configuration });
    const immutableReceipts = async () =>
      (
        await restored.client.query(
          "SELECT to_jsonb(r)-'updated_at' AS receipt FROM app.observed_operation_receipts r ORDER BY scope_key,operation_id"
        )
      ).rows;
    const receiptsBeforeReplay = await immutableReceipts();
    let effects = 0;
    phase = "restored_replay_does_not_repeat_effect";
    for (const [raw, code] of [
      [input.completedOperation, "already_completed"],
      [input.unknownOperation, "unknown"]
    ] as const) {
      await assert.rejects(
        control.execute({ ...raw, revalidate: async () => true }, async () => {
          effects++;
          return "FICTICIO. Não deve executar.";
        }),
        (error: unknown) =>
          !!error && typeof error === "object" && "code" in error && error.code === code
      );
    }
    assert.equal(effects, 0);
    phase = "restored_cross_account_isolation";
    const proof = control.replayProof!({
      ...input.completedOperation,
      revalidate: async () => true
    });
    const otherUser = configuration.capabilities.allowedUserIds.find(
      (id) => id !== proof.scope.userId
    )!;
    const authorization = createRealPilotAuthorization({ pool, configuration });
    assert.equal(proof.scope.kind, "tenant");
    const chatId = randomUUID();
    await restored.client.query(
      "INSERT INTO app.chats(condominium_id,owner_user_id,id,title) VALUES($1,$2,$3,'FICTICIO. Recuperação')",
      [proof.scope.kind === "tenant" ? proof.scope.condominiumId : "", proof.scope.userId, chatId]
    );
    const authoringProof = {
      ...proof,
      kind: "document_write" as const,
      maximumCostMicrounits: configuration.capabilities.authoring.writeMaximumCostMicrounits
    };
    const context = {
      kind: "authoring" as const,
      chatId,
      sourceHash: budgetDigest([]),
      documentVersionIds: []
    };
    assert.equal(await authorization.authorize(authoringProof, context), true);
    assert.equal(
      await authorization.authorize(
        { ...authoringProof, scope: { ...proof.scope, userId: otherUser } },
        context
      ),
      false
    );
    // A replay legitimately advances updated_at in 052. All other receipt fields and all
    // other ledger rows must remain byte-for-byte equivalent after these denial probes.
    assert.deepEqual(await immutableReceipts(), receiptsBeforeReplay);
    const unchanged = (rows: readonly ConsumptionLedgerFingerprint[]) =>
      rows.filter((row) => row.table !== "observed_operation_receipts");
    assertConsumptionLedgersPreserved(
      unchanged(input.ledgers),
      unchanged(await captureConsumptionLedgers(restored.client, true))
    );
    await writeFile(
      join(output, "recovery-result.json"),
      JSON.stringify(
        {
          passed: true,
          phase: "complete",
          backupRestored: true,
          inventoryMatched: true,
          knownCheckSerializationVerified: true,
          checkTruthCasesPerDatabase: 6,
          legacyAndObservedLedgersPreserved: true,
          replayedEffects: effects,
          crossAccountDenied: true,
          bothDatabasesKeptInQuarantine: true,
          activationAuthorized: false,
          providerCalls: 0,
          realDataUsed: false
        },
        null,
        2
      ),
      { flag: "wx" }
    );
    process.stdout.write(
      "Recuperação sintética real-pilot comprovada; nenhuma ativação operacional.\n"
    );
  }
} catch {
  process.stderr.write(`Recuperação real-pilot negada ou incompleta: ${phase}.\n`);
  process.exitCode = 1;
} finally {
  await pool?.end();
  await Promise.allSettled(clients.map((client) => client.end()));
}
