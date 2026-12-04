import { AssertionError } from "node:assert";
import { describe, expect, it } from "vitest";
import {
  combinedSqlConfirmation,
  observedSqlConfirmation,
  parseObservedConsumptionRehearsal
} from "../../scripts/observed-consumption-rehearsal-mode.js";
const environment = () => ({
  OBSERVED_CONSUMPTION_SQL_CONFIRMATION: observedSqlConfirmation,
  OBSERVED_CONSUMPTION_SQL_ADMIN_URL:
    "postgresql://postgres:synthetic-only@127.0.0.1:5432/postgres",
  COMBINED_DOCUMENT_CONSUMPTION_SQL_CONFIRMATION: combinedSqlConfirmation,
  LARGE_ORIGINALS_SQL_CONFIRMATION: "synthetic-ci-only"
});
const args = ["--include-large-originals", "--confirm-synthetic-local"];
describe("guarda pura dos ensaios SQL preparados", () => {
  it("preserva o modo legado de consumo e reconhece somente conjunto explícito", () => {
    expect(
      parseObservedConsumptionRehearsal(["--confirm-synthetic-local"], environment())
        .includeLargeOriginals
    ).toBe(false);
    expect(parseObservedConsumptionRehearsal(args, environment()).includeLargeOriginals).toBe(true);
    expect(
      parseObservedConsumptionRehearsal([...args].reverse(), environment()).adminUrl.hostname
    ).toBe("127.0.0.1");
  });
  it.each([
    { flags: [] },
    { flags: ["--include-large-originals"] },
    { flags: ["--confirm-synthetic-local", "--unexpected"] },
    { flags: [...args, "--include-large-originals"] },
    { flags: ["--confirm-synthetic-local", "--confirm-synthetic-local"] }
  ])("nega flags incompletas/desconhecidas %j", ({ flags }) => {
    expect(() => parseObservedConsumptionRehearsal(flags, environment())).toThrow(AssertionError);
  });
  it.each([
    "OBSERVED_CONSUMPTION_SQL_CONFIRMATION",
    "COMBINED_DOCUMENT_CONSUMPTION_SQL_CONFIRMATION",
    "LARGE_ORIGINALS_SQL_CONFIRMATION"
  ] as const)("nega conjunto sem confirmação %s", (name) => {
    expect(() =>
      parseObservedConsumptionRehearsal(args, { ...environment(), [name]: undefined })
    ).toThrow();
    expect(() =>
      parseObservedConsumptionRehearsal(args, { ...environment(), [name]: "wrong" })
    ).toThrow();
  });
  it.each([
    undefined,
    "",
    "https://postgres:synthetic@127.0.0.1/postgres",
    "postgresql://postgres:synthetic@localhost/postgres",
    "postgresql://postgres:synthetic@example.invalid/postgres",
    "postgresql://postgres:synthetic@127.0.0.1/existing_product",
    "postgresql://runtime:synthetic@127.0.0.1/postgres",
    "postgresql://postgres:synthetic@127.0.0.1/postgres?sslmode=require",
    "postgresql://postgres:synthetic@127.0.0.1/postgres#fragment"
  ])("nega destino não confirmado %j sem I/O", (url) => {
    expect(() =>
      parseObservedConsumptionRehearsal(args, {
        ...environment(),
        OBSERVED_CONSUMPTION_SQL_ADMIN_URL: url
      })
    ).toThrow();
  });
});
