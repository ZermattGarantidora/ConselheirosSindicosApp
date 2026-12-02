import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import type { Pool, PoolClient } from "pg";
import { createPostgresSupportChatStore } from "../../apps/api/support/postgres-support-chat.js";
import {
  assertSupportChatReady,
  supportRecipientFromEnvironment,
  supportRecipientsFromEnvironment
} from "../../apps/api/support/support-startup.js";
import {
  SupportChatError,
  type StoredSupportMessage
} from "../../apps/api/support/support-chat.js";

const user = "11111111-1111-4111-8111-111111111111",
  recipient = "99999999-9999-4999-8999-999999999999",
  condo = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const thread = {
  id: randomUUID(),
  participantId: user,
  condominiumId: condo,
  recipientId: recipient,
  createdAt: "2026-12-01T12:00:00.000Z"
};
const threadRow = {
  id: thread.id,
  participant_id: user,
  condominium_id: condo,
  recipient_id: recipient,
  created_at: thread.createdAt
};
const message: StoredSupportMessage = {
  id: randomUUID(),
  threadId: thread.id,
  sender: "participant",
  senderId: user,
  requestId: randomUUID(),
  inputHash: "a".repeat(64),
  text: "FICTÍCIO. Mensagem privada.",
  createdAt: thread.createdAt
};
const messageRow = {
  id: message.id,
  thread_id: thread.id,
  sender: message.sender,
  body: message.text,
  input_hash: message.inputHash,
  created_at: message.createdAt
};
function mock(run: (sql: string, values?: readonly unknown[]) => unknown = () => ({ rows: [] })) {
  const query = vi.fn(async (sql: string, values?: readonly unknown[]) => run(sql, values)),
    release = vi.fn();
  const pool = {
    connect: vi.fn(async () => ({ query, release }) as unknown as PoolClient)
  } as unknown as Pick<Pool, "connect">;
  return { query, release, pool, store: createPostgresSupportChatStore(pool) };
}
it("AC-8304: scoped reads, inbox and history use runtime, bound values, COMMIT and release", async () => {
  const h = mock((sql) => ({
    rows: sql.startsWith("SELECT * FROM app.support_threads")
      ? [threadRow]
      : sql.startsWith("SELECT * FROM app.support_messages")
        ? [messageRow]
        : []
  }));
  expect(await h.store.find(user, thread.id, condo)).toEqual(thread);
  expect(await h.store.findParticipant(user, condo)).toEqual(thread);
  expect(await h.store.inbox(recipient)).toEqual([thread]);
  expect(await h.store.inbox(recipient, `${thread.createdAt}|${thread.id}`)).toEqual([thread]);
  expect(
    await h.store.messages(user, thread.id, `${message.createdAt}|${message.id}`, condo)
  ).toEqual([
    {
      id: message.id,
      threadId: thread.id,
      sender: "participant",
      text: message.text,
      createdAt: message.createdAt
    }
  ]);
  expect(await h.store.messages(recipient, thread.id)).toHaveLength(1);
  expect(h.query).toHaveBeenCalledWith("SET LOCAL ROLE app_runtime");
  expect(h.query).toHaveBeenCalledWith(expect.stringContaining("set_config"), [user, condo]);
  expect(h.query).toHaveBeenCalledWith(expect.stringContaining("set_config"), [recipient, ""]);
  expect(h.query.mock.calls.some(([sql]) => sql.includes(message.text))).toBe(false);
  expect(h.query).toHaveBeenCalledWith("COMMIT");
  expect(h.release).toHaveBeenCalledTimes(6);
  expect(await mock().store.find(user, thread.id, condo)).toBeUndefined();
  expect(await mock().store.findParticipant(user, condo)).toBeUndefined();
});
it("AC-8303/04: append checks immutable scope and returns the persisted result, including replay", async () => {
  const h = mock((sql) => ({
    rows: sql.startsWith("SELECT * FROM app.support_threads")
      ? [threadRow]
      : sql.startsWith("SELECT * FROM app.support_messages")
        ? [messageRow]
        : []
  }));
  const result = await h.store.append(user, thread, message);
  expect(result).not.toHaveProperty("inputHash");
  expect(result.text).toBe(message.text);
  expect(h.query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO app.support_threads"), [
    thread.id,
    user,
    condo,
    recipient,
    thread.createdAt
  ]);
  await h.store.append(recipient, thread, { ...message, senderId: recipient, sender: "support" });
  expect(
    h.query.mock.calls.filter(([sql]) => sql.startsWith("INSERT INTO app.support_threads"))
  ).toHaveLength(1);
  expect(h.release).toHaveBeenCalledTimes(2);
});
it.each(["missing-thread", "missing-message", "conflict", "query", "commit", "rollback"])(
  "AC-8303/04: %s never confirms a failed write",
  async (failure) => {
    const h = mock((sql) => {
      if (
        (failure === "query" && sql.startsWith("INSERT")) ||
        (failure === "commit" && sql === "COMMIT") ||
        (failure === "rollback" && ["COMMIT", "ROLLBACK"].includes(sql))
      )
        throw new Error("FICTÍCIO. PRIVATE-CANARY");
      return {
        rows: sql.startsWith("SELECT * FROM app.support_threads")
          ? failure === "missing-thread"
            ? []
            : [threadRow]
          : sql.startsWith("SELECT * FROM app.support_messages")
            ? failure === "missing-message"
              ? []
              : [
                  {
                    ...messageRow,
                    input_hash: failure === "conflict" ? "b".repeat(64) : message.inputHash
                  }
                ]
            : []
      };
    });
    await expect(h.store.append(user, thread, message)).rejects.toMatchObject({
      statusCode: failure === "missing-thread" ? 404 : failure === "conflict" ? 409 : 503
    });
    expect(h.query).toHaveBeenCalledWith("ROLLBACK");
    expect(h.release).toHaveBeenCalledOnce();
  }
);
it("AC-8305: activation is opt-in with a unique configured reviewer", () => {
  expect(supportRecipientFromEnvironment({}, recipient)).toBeUndefined();
  expect(
    supportRecipientFromEnvironment({ ALVITRA_SUPPORT_ENABLED: "false" }, recipient)
  ).toBeUndefined();
  expect(supportRecipientFromEnvironment({ ALVITRA_SUPPORT_ENABLED: " TRUE " }, recipient)).toBe(
    recipient
  );
  expect(
    supportRecipientFromEnvironment({
      ALVITRA_SUPPORT_ENABLED: "true",
      SUPPORT_REVIEWER_USER_ID: recipient
    })
  ).toBe(recipient);
  for (const [flag, id] of [
    ["yes", recipient],
    ["true", undefined],
    ["true", "invalid"]
  ])
    expect(() => supportRecipientFromEnvironment({ ALVITRA_SUPPORT_ENABLED: flag }, id)).toThrow();
});
it("AC-8303: colisão de chave em outro condomínio devolve 409 sem ler o conteúdo oculto por RLS", async () => {
  const h = mock((sql) => ({
    rows: sql.startsWith("SELECT * FROM app.support_threads") ? [threadRow] : [],
    rowCount: sql.startsWith("INSERT INTO app.support_messages") ? 0 : undefined
  }));
  await expect(h.store.append(user, thread, message)).rejects.toMatchObject({ statusCode: 409 });
  expect(h.query).toHaveBeenCalledWith("ROLLBACK");
});
it("AC-8305: startup requires the observed RLS/grants/account result, never silent RAM fallback", async () => {
  const h = mock((sql) => ({ rows: sql.startsWith("SELECT (") ? [{ ready: true }] : [] }));
  await assertSupportChatReady(h.pool, recipient);
  expect(h.query).toHaveBeenCalledWith("BEGIN READ ONLY");
  expect(h.query).toHaveBeenCalledWith("COMMIT");
  for (const ready of [false, null, undefined]) {
    const bad = mock((sql) => ({
      rows: sql.startsWith("SELECT (") ? (ready === undefined ? [] : [{ ready }]) : []
    }));
    await expect(assertSupportChatReady(bad.pool, recipient)).rejects.toThrow(
      "banco não comprovou"
    );
    expect(bad.release).toHaveBeenCalledOnce();
  }
  const bad = mock(() => {
    throw new Error("PRIVATE-CANARY");
  });
  await expect(assertSupportChatReady(bad.pool, recipient)).rejects.toThrow("banco não comprovou");
  expect(bad.release).toHaveBeenCalledOnce();
  expect(new SupportChatError(409).statusCode).toBe(409);
});

it("AC-8306/07: vínculos são atômicos com a primeira mensagem, nunca acrescentados por replay", async () => {
  const recipients = [recipient, randomUUID()];
  let created = true;
  const h = mock((sql) => ({
    rows: sql.startsWith("SELECT * FROM app.support_threads")
      ? [threadRow]
      : sql.startsWith("SELECT * FROM app.support_messages")
        ? [messageRow]
        : [],
    rowCount: sql.startsWith("INSERT INTO app.support_threads") ? Number(created) : 1
  }));
  await h.store.append(user, { ...thread, recipientIds: recipients }, message);
  expect(h.query).toHaveBeenCalledWith(
    expect.stringContaining("INSERT INTO app.support_thread_recipients"),
    [thread.id, recipients]
  );
  created = false;
  await h.store.append(user, { ...thread, recipientIds: [...recipients, randomUUID()] }, message);
  expect(
    h.query.mock.calls.filter(([sql]) =>
      sql.startsWith("INSERT INTO app.support_thread_recipients")
    )
  ).toHaveLength(1);
  const failing = mock((sql) => {
    if (sql.startsWith("INSERT INTO app.support_thread_recipients"))
      throw new Error("PRIVATE-CANARY");
    return { rows: [], rowCount: 1 };
  });
  await expect(
    failing.store.append(user, { ...thread, recipientIds: recipients }, message)
  ).rejects.toMatchObject({ statusCode: 503 });
  expect(failing.query).toHaveBeenCalledWith("ROLLBACK");
  expect(failing.query).not.toHaveBeenCalledWith("COMMIT");
});
it("AC-8307: lista explícita tem precedência e startup verifica cada conta e as três tabelas", async () => {
  const ids = [recipient, randomUUID()];
  expect(
    supportRecipientsFromEnvironment({
      ALVITRA_SUPPORT_ENABLED: "true",
      SUPPORT_REVIEWER_USER_IDS: [...ids, ids[0]!.toUpperCase()].join(","),
      SUPPORT_REVIEWER_USER_ID: "invalid"
    })
  ).toEqual([...ids].sort());
  for (const value of ["", "invalid", `${recipient},invalid`, Array(21).fill(recipient).join(",")])
    expect(() =>
      supportRecipientsFromEnvironment({
        ALVITRA_SUPPORT_ENABLED: "true",
        SUPPORT_REVIEWER_USER_IDS: value,
        SUPPORT_REVIEWER_USER_ID: recipient
      })
    ).toThrow();
  expect(() =>
    supportRecipientFromEnvironment({
      ALVITRA_SUPPORT_ENABLED: "true",
      SUPPORT_REVIEWER_USER_IDS: ids.join(",")
    })
  ).toThrow();
  let checked = 0;
  const h = mock((sql) => ({
    rows: sql.startsWith("SELECT (") ? [{ ready: ++checked !== 2 }] : []
  }));
  await expect(assertSupportChatReady(h.pool, ids)).rejects.toThrow("banco não comprovou");
  expect(h.query).toHaveBeenCalledWith("SELECT set_config('app.user_id',$1,true)", [ids[0]]);
  expect(h.query).toHaveBeenCalledWith("SELECT set_config('app.user_id',$1,true)", [ids[1]]);
  expect(h.query).toHaveBeenCalledWith(expect.stringContaining("'support_thread_recipients'"));
  expect(h.query).toHaveBeenCalledWith("ROLLBACK");
  await expect(assertSupportChatReady(mock().pool, [])).rejects.toThrow("banco não comprovou");
});
