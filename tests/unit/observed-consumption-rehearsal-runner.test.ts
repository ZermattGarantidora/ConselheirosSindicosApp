import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  version: "170012",
  instances: [] as string[],
  queries: [] as string[],
  poolCreated: false
}));
vi.mock("pg", () => ({
  Client: class {
    constructor(options: { connectionString: string }) {
      state.instances.push(options.connectionString);
    }
    async connect() {}
    async query(sql: string) {
      state.queries.push(sql);
      if (sql === "SHOW server_version_num")
        return { rows: [{ server_version_num: state.version }] };
      if (sql.startsWith("CREATE DATABASE"))
        throw new Error("synthetic-existing-database-native-detail");
      throw new Error("Unexpected mock query; no SQL is executed.");
    }
    async end() {}
  },
  Pool: class {
    constructor() {
      state.poolCreated = true;
      throw new Error("Existing database must never be reused.");
    }
  }
}));
vi.mock("node:fs/promises", () => ({
  mkdir: vi.fn(async () => {}),
  writeFile: vi.fn(async () => {}),
  readFile: vi.fn(async () => {
    throw new Error("Unexpected file read in guard test.");
  }),
  readdir: vi.fn(async () => [])
}));
const oldArgs = [...process.argv],
  oldExit = process.exitCode;
let stderr = "";
beforeEach(() => {
  vi.resetModules();
  state.version = "170012";
  state.instances = [];
  state.queries = [];
  state.poolCreated = false;
  stderr = "";
  process.exitCode = undefined;
  process.argv = [
    "node",
    "synthetic-runner",
    "--include-large-originals",
    "--confirm-synthetic-local"
  ];
  vi.stubEnv("OBSERVED_CONSUMPTION_SQL_CONFIRMATION", "synthetic-local-only");
  vi.stubEnv("COMBINED_DOCUMENT_CONSUMPTION_SQL_CONFIRMATION", "synthetic-combined-ci-only");
  vi.stubEnv("LARGE_ORIGINALS_SQL_CONFIRMATION", "synthetic-ci-only");
  vi.stubEnv(
    "OBSERVED_CONSUMPTION_SQL_ADMIN_URL",
    "postgresql://postgres:synthetic-only@127.0.0.1:5432/postgres"
  );
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
});
afterEach(() => {
  process.argv = [...oldArgs];
  process.exitCode = oldExit;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
it("CREATE que encontra banco existente encerra sem cliente do destino ou migrations - apenas mocks", async () => {
  await import("../../scripts/verify-observed-consumption-postgres.js");
  expect(process.exitCode).toBe(1);
  expect(state.instances).toHaveLength(1);
  expect(new URL(state.instances[0]!).pathname).toBe("/postgres");
  expect(state.poolCreated).toBe(false);
  expect(state.queries).toEqual([
    "SHOW server_version_num",
    'CREATE DATABASE "alvitra_large_synthetic_ci"'
  ]);
  expect(stderr).toContain("create_owned_database");
  expect(stderr).not.toContain("native-detail");
  expect(stderr).not.toContain("postgresql://");
});
it("major diferente de17 nega antes de CREATE - apenas mocks", async () => {
  state.version = "160009";
  await import("../../scripts/verify-observed-consumption-postgres.js");
  expect(process.exitCode).toBe(1);
  expect(state.instances).toHaveLength(1);
  expect(state.queries).toEqual(["SHOW server_version_num"]);
  expect(state.poolCreated).toBe(false);
  expect(stderr).toContain("validate_postgresql_17");
});
it("confirmação ausente nega antes até do cliente administrador - apenas mocks", async () => {
  vi.stubEnv("COMBINED_DOCUMENT_CONSUMPTION_SQL_CONFIRMATION", "");
  await import("../../scripts/verify-observed-consumption-postgres.js");
  expect(process.exitCode).toBe(1);
  expect(state.instances).toEqual([]);
  expect(state.queries).toEqual([]);
  expect(state.poolCreated).toBe(false);
  expect(stderr).toContain("guards");
});
