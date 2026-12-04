import type { Client } from "pg";
import { expect, it } from "vitest";
import {
  assertConsumptionLedgersPreserved,
  captureConsumptionLedgers
} from "../../scripts/sql-consumption-preservation.js";
const catalog = [
  "access_login_attempts",
  "hosted_call_control",
  "hosted_call_daily",
  "hosted_call_records",
  "operation_budget_policy",
  "operation_budget_receipts",
  "observed_consumption_policy",
  "observed_operation_receipts",
  "operation_consumption_identities",
  "hosted_consumption_identities",
  "observed_hosted_call_control",
  "observed_hosted_call_daily",
  "observed_hosted_call_records"
];
function fixture() {
  const state = { observedHash: "a".repeat(64), names: [...catalog], invalidHash: false };
  const client = {
    async query(sql: string) {
      if (sql.includes("information_schema.tables"))
        return { rows: state.names.map((table_name) => ({ table_name })) };
      const table = /FROM app\."([a-z_]+)" AS t/u.exec(sql)?.[1];
      if (!table || !catalog.includes(table)) throw new Error("Unexpected mocked query.");
      return {
        rows: [
          {
            sha256: state.invalidHash
              ? "invalid"
              : table === "observed_operation_receipts"
                ? state.observedHash
                : "a".repeat(64),
            count: 1
          }
        ]
      };
    }
  } as unknown as Pick<Client, "query">;
  return { state, client };
}
it("alterar recibo observado após052 faz a preservação falhar - sem banco", async () => {
  const f = fixture();
  const before = await captureConsumptionLedgers(f.client, true);
  f.state.observedHash = "b".repeat(64);
  const after = await captureConsumptionLedgers(f.client, true);
  expect(() => assertConsumptionLedgersPreserved(before, after)).toThrow();
  expect(before.some((row) => row.table === "observed_operation_receipts")).toBe(true);
});
it("antes052 exige somente os6 ledgers legados; depois052 captura13 e ignora tabela alheia", async () => {
  const f = fixture();
  expect(await captureConsumptionLedgers(f.client, false)).toHaveLength(6);
  f.state.names.push("unrelated_payloads");
  const before = await captureConsumptionLedgers(f.client, true);
  expect(before).toHaveLength(13);
  expect(() => assertConsumptionLedgersPreserved(before, before)).not.toThrow();
});
it("não trata ledger esperado ausente ou fingerprint inválido como preservado", async () => {
  const f = fixture();
  f.state.names = f.state.names.filter((name) => name !== "operation_budget_receipts");
  await expect(captureConsumptionLedgers(f.client, false)).rejects.toThrow();
  f.state.names = [...catalog];
  f.state.invalidHash = true;
  await expect(captureConsumptionLedgers(f.client, true)).rejects.toThrow();
});
