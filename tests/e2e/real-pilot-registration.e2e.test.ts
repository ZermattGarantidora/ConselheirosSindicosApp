import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { randomUUID } from "node:crypto";
import { it, expect, vi } from "vitest";
import type { Pool } from "pg";
import { createApi } from "../../apps/api/app/create-api.js";
import { createLocalAccessCodeService } from "../../apps/api/identity/local-access-code-store.js";
import { createInMemoryConversationStore } from "../../apps/api/answers/conversation-store.js";
import { createRealPilotApiOperationControl } from "../../apps/api/security/real-pilot-authorization.js";
import { createSyntheticObservedConsumption } from "../../apps/api/security/observed-consumption.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import type { Membership, UserId } from "../../apps/api/identity/authorized-condominium-context.js";
import type {
  CondominiumDirectory,
  CreateCondominiumInput,
  AuthorizedCondominium
} from "../../apps/api/identity/postgres-condominium-directory.js";
import type { AnswerGatewayInput } from "../../apps/api/answers/answer-gateway.js";
import { generalAnswer } from "../../apps/api/answers/openai-answer-gateway.js";
import { createAnswerTelemetry } from "../unit/answer-use-case.test-support.js";
import { realPilotFixture, realFixtureB } from "../fixtures/real-pilot.js";
import { observedFixtureNow, observedFixtureUser } from "../fixtures/observed-execution.js";

it("AC-8807: duas contas vazias completam cadastro conversacional e retomam sem compartilhar dados (adapters sintéticos)", async () => {
  const f = realPilotFixture();
  const directory = await mkdtemp(join(tmpdir(), "alvitra-real-registration-"));
  const access = await createLocalAccessCodeService(directory);
  const store = createInMemoryConversationStore();
  const registrations = new Map<
    string,
    { userId: UserId; input: CreateCondominiumInput; public: AuthorizedCondominium }
  >();
  const memberships = new Map<string, Membership>();
  const condominiumDirectory: CondominiumDirectory = {
    listAuthorized: async (user) =>
      [...registrations.values()].filter((r) => r.userId === user).map((r) => r.public),
    findAuthorizedByCnpj: async () => undefined,
    createForUser: async (user, input) => {
      const id = randomUUID(),
        entry = {
          condominiumId: id,
          name: input.name,
          detail: "FICTÍCIO",
          roleKey: "manager" as const
        };
      registrations.set(id, { userId: user, input, public: entry });
      memberships.set(`${user}:${id}`, {
        userId: user,
        condominiumId: createCondominiumId(id),
        roleKey: "manager",
        status: "active",
        validFrom: new Date(observedFixtureNow - 60000),
        revision: "synthetic-new-member"
      });
      return entry;
    },
    leaveForUser: async () => {
      throw Error("Out of test scope");
    },
    deleteForUser: async () => {
      throw Error("Out of test scope");
    }
  };
  const client = {
    query: async (sql: string) => ({ rows: sql.includes("AS allowed") ? [{ allowed: true }] : [] }),
    release: () => {}
  };
  const pool = { connect: async () => client } as unknown as Pick<Pool, "connect">;
  const consumption = createSyntheticObservedConsumption({
    confirmation: "synthetic-only",
    policy: f.input.consumptionPolicy,
    authorizeOperation: async () => true,
    now: () => new Date(observedFixtureNow)
  });
  const generate = vi.fn(async (input: AnswerGatewayInput) => {
    if (input.task !== "setup_turn")
      return {
        output: generalAnswer("FICTÍCIO. Como prefere ser chamado?"),
        telemetry: createAnswerTelemetry()
      };
    const turn = JSON.parse(input.question);
    const value = ["condominium_count", "unit_count"].includes(turn.stage)
      ? Number(turn.currentMessage)
      : turn.currentMessage;
    const replies: Record<string, string> = {
      manager_name: "FICTÍCIO. Quantos condomínios você administra?",
      condominium_count: "FICTÍCIO. Qual é o nome do condomínio?",
      condominium_name: "FICTÍCIO. Quantas unidades tem o condomínio?",
      unit_count: "FICTÍCIO. Em que posso ajudar com o condomínio?"
    };
    return {
      output: generalAnswer(
        JSON.stringify({ intent: "answer", field: turn.stage, value, reply: replies[turn.stage] })
      ),
      telemetry: createAnswerTelemetry()
    };
  });
  const build = () =>
    createApi({
      membershipRepository: {
        findMembership: async ({ userId, condominiumId }) =>
          memberships.get(`${userId}:${condominiumId}`)
      },
      accountAuth: {
        register: async () => {
          throw Error("No public registration");
        },
        login: async () => {
          throw Error("No password login");
        },
        loginWithGoogle: async () => {
          throw Error("No Google login");
        },
        authenticate: async () => undefined,
        logout: async () => {}
      },
      condominiumDirectory,
      accessCodeAuth: access,
      conversationStore: store,
      setupMessageGateway: { generate },
      secureCookies: true,
      now: () => new Date(observedFixtureNow),
      operationControl: createRealPilotApiOperationControl({
        pool,
        configuration: f.configuration,
        store: consumption.ports.operationStore,
        now: () => observedFixtureNow
      })
    });
  let app = build();
  try {
    const login = async (user: string) => {
      const code = await access.provision(user);
      const response = await app.inject({
        method: "POST",
        url: "/v1/access/login",
        payload: { code }
      });
      expect(response.statusCode).toBe(200);
      return String(response.headers["set-cookie"]).split(";")[0]!;
    };
    const cookies = [await login(observedFixtureUser), await login(realFixtureB)];
    for (const cookie of cookies) {
      expect((await app.inject({ url: "/v1/condominiums", headers: { cookie } })).json()).toEqual({
        condominiums: []
      });
      expect(
        (await app.inject({ url: "/v1/chat/setup-history", headers: { cookie } })).json().entries
      ).toEqual([]);
      expect(
        (await app.inject({ url: "/v1/chat/bootstrap", headers: { cookie } })).statusCode
      ).toBe(404);
    }
    expect(memberships.size).toBe(0);
    expect(registrations.size).toBe(0);
    const ids: string[] = [];
    for (const [index, cookie] of cookies.entries()) {
      const history: { role: "assistant" | "user"; text: string }[] = [];
      for (const [stage, message] of [
        ["manager_name", `Pessoa Fictícia ${index === 0 ? "A" : "B"}`],
        ["condominium_count", "1"],
        ["condominium_name", `Condomínio FICTÍCIO ${index + 1}`],
        ["unit_count", String(10 + index)]
      ] as const) {
        const response = await app.inject({
          method: "POST",
          url: "/v1/chat/setup-turn",
          headers: { cookie, "x-conversation-request-id": randomUUID() },
          payload: { stage, message, history }
        });
        expect(response.statusCode, response.body).toBe(200);
        expect(response.json().update.field).toBe(stage);
        history.push(
          { role: "user", text: message },
          { role: "assistant", text: response.json().message }
        );
        if (stage === "condominium_count") {
          await app.close();
          app = build();
          const resumed = await app.inject({ url: "/v1/chat/setup-history", headers: { cookie } });
          expect(resumed.statusCode).toBe(200);
          expect(resumed.json().entries).toHaveLength(2);
        }
      }
      const created = await app.inject({
        method: "POST",
        url: "/v1/condominiums",
        headers: { cookie, "x-conversation-request-id": randomUUID() },
        payload: { name: `Condomínio FICTÍCIO ${index + 1}`, unitCount: 10 + index }
      });
      expect(created.statusCode, created.body).toBe(201);
      ids.push(created.json().condominiumId);
      const chatId = randomUUID();
      expect(
        (
          await app.inject({
            method: "POST",
            url: `/v1/condominiums/${ids[index]}/chats/${chatId}/setup-history`,
            headers: { cookie },
            payload: {}
          })
        ).statusCode
      ).toBe(204);
      const timeline = await app.inject({
        url: `/v1/condominiums/${ids[index]}/chats/${chatId}/messages`,
        headers: { cookie }
      });
      expect(timeline.statusCode).toBe(200);
      expect(timeline.body).toContain(`Pessoa Fictícia ${index === 0 ? "A" : "B"}`);
      const other = cookies[1 - index]!;
      expect(
        (
          await app.inject({
            url: `/v1/condominiums/${ids[index]}/chats/${chatId}/messages`,
            headers: { cookie: other }
          })
        ).statusCode
      ).toBe(403);
    }
    await app.close();
    app = build();
    for (const [index, cookie] of cookies.entries()) {
      const response = await app.inject({
        url: "/v1/condominiums",
        headers: { cookie, "x-development-user-id": "forged" }
      });
      expect(
        response.json().condominiums.map((c: AuthorizedCondominium) => c.condominiumId)
      ).toEqual([ids[index]]);
      expect(
        (await app.inject({ url: "/v1/chat/setup-history", headers: { cookie } })).json().entries
      ).toEqual([]);
      expect(registrations.get(ids[index]!)?.input.unitCount).toBe(10 + index);
    }
    expect(generate).toHaveBeenCalledTimes(8);
    // Shared in-memory adapters verify routing and continuity only, never PostgreSQL durability.
    expect(store.durable).toBe(false);
  } finally {
    await app.close();
    expect(resolve(dirname(directory))).toBe(resolve(tmpdir()));
    expect(basename(directory)).toMatch(/^alvitra-real-registration-/u);
    await rm(directory, { recursive: true, force: true });
  }
});
