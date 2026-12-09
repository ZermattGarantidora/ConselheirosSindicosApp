import { it, expect } from "vitest";
import { parseRealPilotRehearsal } from "../../scripts/real-pilot-rehearsal-mode.js";
it("AC-8809: autorização anterior da 087 não autoriza o ensaio 088 nem aceita banco existente/remoto", () => {
  const environment = {
    REAL_PILOT_SQL_CONFIRMATION: "synthetic-real-pilot-only",
    OBSERVED_EXECUTION_SQL_CONFIRMATION: "synthetic-execution-binding-only",
    OBSERVED_EXECUTION_SQL_ADMIN_URL:
      "postgresql://postgres:synthetic-only@127.0.0.1:54329/postgres"
  };
  expect(
    parseRealPilotRehearsal(["--confirm-synthetic-local"], environment).adminUrl.hostname
  ).toBe("127.0.0.1");
  expect(() => parseRealPilotRehearsal([], environment)).toThrow();
  expect(() =>
    parseRealPilotRehearsal(["--confirm-synthetic-local"], {
      ...environment,
      REAL_PILOT_SQL_CONFIRMATION: undefined
    })
  ).toThrow();
  for (const url of [
    "postgresql://postgres:synthetic-only@remote.invalid:54329/postgres",
    "postgresql://postgres:synthetic-only@127.0.0.1:54329/product",
    "postgresql://postgres:private@127.0.0.1:54329/postgres"
  ])
    expect(() =>
      parseRealPilotRehearsal(["--confirm-synthetic-local"], {
        ...environment,
        OBSERVED_EXECUTION_SQL_ADMIN_URL: url
      })
    ).toThrow();
});
