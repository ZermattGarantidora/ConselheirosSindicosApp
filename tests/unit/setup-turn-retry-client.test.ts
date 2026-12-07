import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync("apps/web/App.tsx", "utf8");
const start = source.indexOf("  async function requestSetupTurn(");
const end = source.indexOf("\n  async function startCondominiumConversation(", start);
expect(start).toBeGreaterThan(0);
expect(end).toBeGreaterThan(start);
const code = ts.transpileModule(`export ${source.slice(start, end).trim()}`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;
const valid = () =>
  Response.json({ intent: "unclear", message: "FICTÍCIO. Pode confirmar o nome?", update: null });
function harness(responses: Array<() => Promise<Response> | Response>) {
  const pendingSetupTurn = { current: undefined as undefined | { key: string; body: string } };
  const state = {
    userId: "synthetic-retry-user",
    scope: "synthetic-setup-session",
    stage: "manager_name",
    enabled: true,
    messages: [{ role: "assistant", text: "FICTÍCIO. Como prefere ser chamado?" }]
  };
  const bodies: string[] = [];
  const request = vi.fn(async (_url: string, init: RequestInit) => {
    bodies.push(String(init.body));
    const response = responses.shift();
    if (!response) throw Error("Envio extra inesperado.");
    return response();
  });
  const call = (message = "Pessoa Fictícia") => {
    const bindings = {
      authMode: "real",
      setupInProgress: state.enabled,
      developmentIdentity: { userId: state.userId },
      timelineScope: state.scope,
      setupStage: state.stage,
      setupManagerName: "",
      setupCondominiumName: "",
      setupCondominiumTotal: 0,
      setupCondominiumIndex: 1,
      context: undefined,
      setupMessages: [...state.messages],
      pendingSetupTurn,
      appendSetupMessage: (role: string, text: string) => state.messages.push({ role, text }),
      conversationFetch: request,
      requestHeaders: () => ({}),
      readMessage: async (response: Response, fallback: string) => {
        const result = (await response.json()) as { message?: string };
        return result.message ?? fallback;
      }
    };
    const result: { requestSetupTurn?: (message: string) => Promise<unknown> } = {};
    new Function("exports", ...Object.keys(bindings), code)(result, ...Object.values(bindings));
    return result.requestSetupTurn!(message);
  };
  return { state, pendingSetupTurn, call, bodies, request };
}

describe("AC-5820 — snapshot e bolha da intenção de cadastro", () => {
  it.each(["http503", "network", "body-loss"])(
    "%s conserva payload e uma bolha até ACK válido",
    async (kind) => {
      const failure = () => {
        if (kind === "network") throw new TypeError("Synthetic network failure");
        return kind === "http503"
          ? Response.json({ message: "FICTÍCIO. Falha temporária." }, { status: 503 })
          : new Response('{"message":', { status: 200 });
      };
      const h = harness([failure, valid]);
      const original = structuredClone(h.state.messages);
      await expect(h.call()).rejects.toThrow(
        kind === "network" ? "Não foi possível confirmar a resposta." : undefined
      );
      expect(h.pendingSetupTurn.current).toBeDefined();
      expect(h.state.messages.filter((m) => m.role === "user")).toHaveLength(1);
      await h.call();
      expect(h.bodies).toHaveLength(2);
      expect(h.bodies[1]).toBe(h.bodies[0]);
      expect(JSON.parse(h.bodies[1]!).history).toEqual(original);
      expect(h.state.messages.filter((m) => m.role === "user")).toHaveLength(1);
      expect(h.pendingSetupTurn.current).toBeUndefined();
    }
  );

  it("confirmação libera nova intenção na mesma etapa, mesmo com o mesmo texto", async () => {
    const h = harness([valid, valid]);
    await h.call();
    await h.call();
    expect(h.bodies[1]).not.toBe(h.bodies[0]);
    expect(JSON.parse(h.bodies[1]!).history.at(-1)).toEqual({
      role: "user",
      text: "Pessoa Fictícia"
    });
    expect(h.state.messages.filter((m) => m.role === "user")).toHaveLength(2);
  });

  it("outro texto após falha inicia outra intenção sem reutilizar o payload", async () => {
    const h = harness([() => Response.json({}, { status: 503 }), valid]);
    await expect(h.call()).rejects.toThrow();
    await h.call("Outro nome fictício");
    expect(JSON.parse(h.bodies[1]!).message).toBe("Outro nome fictício");
    expect(h.bodies[1]).not.toBe(h.bodies[0]);
    expect(h.state.messages.filter((m) => m.role === "user")).toHaveLength(2);
  });

  it.each(["userId", "scope", "stage"] as const)(
    "troca de %s não reutiliza snapshot privado anterior",
    async (field) => {
      const h = harness([() => Response.json({}, { status: 503 }), valid]);
      await expect(h.call()).rejects.toThrow();
      const previous = h.pendingSetupTurn.current;
      h.state[field] = `synthetic-other-${field}`;
      h.state.messages = [{ role: "assistant", text: "FICTÍCIO. Histórico do outro escopo." }];
      await h.call();
      expect(JSON.parse(h.bodies[1]!).history).toEqual([
        { role: "assistant", text: "FICTÍCIO. Histórico do outro escopo." }
      ]);
      expect(h.bodies[1]).not.toBe(previous?.body);
    }
  );

  it("fora do cadastro não cria bolha nem envia requisição", async () => {
    const h = harness([]);
    h.state.enabled = false;
    await expect(h.call()).rejects.toThrow("ainda não está disponível");
    expect(h.request).not.toHaveBeenCalled();
    expect(h.state.messages).toHaveLength(1);
  });

  it("ACK JSON inválido não descarta a intenção pendente", async () => {
    const h = harness([() => Response.json({ message: "FICTÍCIO. Incompleto." }), valid]);
    await expect(h.call()).rejects.toThrow("confirmar a resposta");
    await h.call();
    expect(h.bodies[1]).toBe(h.bodies[0]);
    expect(h.state.messages.filter((m) => m.role === "user")).toHaveLength(1);
  });
});
