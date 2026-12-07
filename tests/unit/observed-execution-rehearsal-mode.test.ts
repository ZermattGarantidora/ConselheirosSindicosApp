import { expect, it } from "vitest";
import {
  observedExecutionSqlConfirmation,
  parseObservedExecutionRehearsal
} from "../../scripts/observed-execution-rehearsal-mode.js";

const args = ["--confirm-synthetic-local"];
const environment = {
  OBSERVED_EXECUTION_SQL_CONFIRMATION: observedExecutionSqlConfirmation,
  OBSERVED_EXECUTION_SQL_ADMIN_URL: "postgresql://postgres:synthetic-only@127.0.0.1:5432/postgres"
};
it("AC-8702: permite somente o administrador sintetico local para criar um banco novo", () => {
  expect(parseObservedExecutionRehearsal(args, environment).adminUrl.hostname).toBe("127.0.0.1");
});
it.each([
  { args: [] },
  { args: ["--confirm-synthetic-local", "--reuse"] },
  { args: [...args, ...args] }
])("AC-8702: nega argumentos $args", ({ args }) => {
  expect(() => parseObservedExecutionRehearsal(args, environment)).toThrow();
});
it.each([undefined, "", "synthetic-local-only", "production"])(
  "AC-8702: nega confirmacao %s",
  (value) => {
    expect(() =>
      parseObservedExecutionRehearsal(args, {
        ...environment,
        OBSERVED_EXECUTION_SQL_CONFIRMATION: value
      })
    ).toThrow();
  }
);
it.each([
  "postgresql://postgres:synthetic-only@db.example.test:5432/postgres",
  "postgresql://postgres:synthetic-only@localhost:5432/postgres",
  "postgresql://postgres:synthetic-only@127.0.0.1:5432/existing",
  "postgresql://runtime:synthetic-only@127.0.0.1:5432/postgres",
  "postgresql://postgres:operator-password@127.0.0.1:5432/postgres",
  "postgresql://postgres:synthetic-only@127.0.0.1/postgres",
  "postgresql://postgres:synthetic-only@127.0.0.1:5432/postgres?options=unsafe",
  "postgresql://postgres:synthetic-only@127.0.0.1:5432/postgres#unsafe",
  "https://postgres:synthetic-only@127.0.0.1:5432/postgres"
])("AC-8702: nega destino fora do contrato local %s", (url) => {
  expect(() =>
    parseObservedExecutionRehearsal(args, { ...environment, OBSERVED_EXECUTION_SQL_ADMIN_URL: url })
  ).toThrow();
});
