import { it, expect, vi } from "vitest";
import type { Pool } from "pg";
import { createPostgresSupportChatStore } from "../../apps/api/support/postgres-support-chat.js";
import { realFixtureAdmin, realFixtureB } from "../fixtures/real-pilot.js";
import { observedFixtureUser } from "../fixtures/observed-execution.js";
it("AC-8806: filtra a coorte no PostgreSQL antes da paginação, sem remover o histórico anterior", async () => {
  const client = {
    query: vi.fn(async (_sql: string, _values?: unknown[]) => {
      void _sql;
      void _values;
      return { rows: [] };
    }),
    release: vi.fn()
  };
  const pool = { connect: async () => client } as unknown as Pick<Pool, "connect">;
  const store = createPostgresSupportChatStore(pool);
  expect(
    await store.inbox(realFixtureAdmin, undefined, [observedFixtureUser, realFixtureB])
  ).toEqual([]);
  const filtered = client.query.mock.calls.find(([sql]) =>
    sql.includes("SELECT * FROM app.support_threads")
  )!;
  expect(filtered[0]).toMatch(/participant_id=ANY\(\$3::uuid\[\]\).*ORDER BY.*LIMIT 51/u);
  expect(filtered[1]).toEqual([null, null, [observedFixtureUser, realFixtureB]]);
  client.query.mockClear();
  await store.inbox(realFixtureAdmin);
  const legacy = client.query.mock.calls.find(([sql]) =>
    sql.includes("SELECT * FROM app.support_threads")
  )!;
  expect(legacy[0]).not.toContain("participant_id=ANY");
  expect(legacy[1]).toEqual([null, null]);
});
