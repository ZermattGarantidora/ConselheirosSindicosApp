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
        throw new Error("synthetic-existing-database-private-detail");
      throw new Error("Unexpected mock query. No SQL is executed.");
    }
    async end() {}
  },
  Pool: class {
    constructor() {
      state.poolCreated = true;
      throw new Error("Never reuse a database.");
    }
  }
}));
vi.mock("node:fs/promises", () => ({
  mkdir: vi.fn(async () => {}),
  writeFile: vi.fn(async () => {}),
  readFile: vi.fn(async () => {
    throw new Error("No file read before the guards.");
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
  process.argv = ["node", "synthetic-runner", "--confirm-synthetic-local"];
  vi.stubEnv("OBSERVED_EXECUTION_SQL_CONFIRMATION", "synthetic-execution-binding-only");
  vi.stubEnv(
    "OBSERVED_EXECUTION_SQL_ADMIN_URL",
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
it("AC-8702: CREATE falha sem reusar destino, ler migrations ou divulgar erro nativo - mocks", async () => {
  await import("../../scripts/verify-observed-execution-postgres.js");
  expect(process.exitCode).toBe(1);
  expect(state.instances).toHaveLength(1);
  expect(new URL(state.instances[0]!).pathname).toBe("/postgres");
  expect(state.queries[0]).toBe("SHOW server_version_num");
  expect(state.queries[1]).toMatch(/^CREATE DATABASE "alvitra_execution_[a-f0-9]{32}"$/u);
  expect(state.queries).toHaveLength(2);
  expect(state.poolCreated).toBe(false);
  expect(stderr).toContain("create_owned_database");
  expect(stderr).not.toContain("private-detail");
  expect(stderr).not.toContain("postgresql://");
});
it("AC-8702: PostgreSQL diferente de 17 nega antes de criar banco - mocks", async () => {
  state.version = "160009";
  await import("../../scripts/verify-observed-execution-postgres.js");
  expect(process.exitCode).toBe(1);
  expect(state.queries).toEqual(["SHOW server_version_num"]);
  expect(state.instances).toHaveLength(1);
  expect(state.poolCreated).toBe(false);
  expect(stderr).toContain("validate_postgresql_17");
});
it("AC-8702: confirmacao ausente nega antes de cliente, arquivo ou banco - mocks", async () => {
  vi.stubEnv("OBSERVED_EXECUTION_SQL_CONFIRMATION", "");
  await import("../../scripts/verify-observed-execution-postgres.js");
  expect(process.exitCode).toBe(1);
  expect(state.instances).toEqual([]);
  expect(state.queries).toEqual([]);
  expect(state.poolCreated).toBe(false);
  expect(stderr).toContain("guards");
});
