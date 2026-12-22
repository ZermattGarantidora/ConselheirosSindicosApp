import { expect, it, vi } from "vitest";
import { createApi } from "../../apps/api/app/create-api.js";
import { createUserId } from "../../apps/api/identity/authorized-condominium-context.js";
import { createDevelopmentIdentityRepository } from "../../apps/api/identity/development-identity-repository.js";
import { createInMemoryAccountSecurityBundle } from "../../apps/api/identity/in-memory-account-security.js";
import type { AccessCodeService } from "../../apps/api/identity/access-code.js";

it("limita bootstrap, lista, documentos, histórico e criação aos destinos consumidos da sessão de titular", async () => {
  let destinations = ["alameda"];
  const createForUser = vi.fn();
  const app = createApi({
    ...createInMemoryAccountSecurityBundle(),
    membershipRepository: createDevelopmentIdentityRepository(),
    authenticateHolder: async () => ({
      userId: createUserId("sindico-demo"),
      displayName: "Fictício",
      email: "fixture@example.invalid",
      condominiumIds: destinations
    }),
    accessCodeAuth: { authenticate: vi.fn() } as unknown as AccessCodeService,
    condominiumDirectory: {
      listAuthorized: async () =>
        ["bosque", "alameda"].map((condominiumId) => ({
          condominiumId,
          name: condominiumId,
          detail: "Fixture",
          roleKey: "manager"
        })),
      createForUser,
      findAuthorizedByCnpj: vi.fn(),
      leaveForUser: vi.fn(),
      deleteForUser: vi.fn()
    }
  });
  const headers = { cookie: "conselheiro_session=fixture", "x-alvitra-session": "holder" };
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  try {
    expect((await get("/v1/chat/bootstrap")).json().condominiumId).toBe("alameda");
    for (const url of ["/v1/condominiums", "/v1/chat/condominiums"]) {
      expect(
        (await get(url)).json().condominiums.map((c: { condominiumId: string }) => c.condominiumId)
      ).toEqual(["alameda"]);
    }
    for (const suffix of ["history", "documents", "documents/fixture/file", "chats"]) {
      expect((await get("/v1/condominiums/bosque/" + suffix)).statusCode).toBe(403);
    }
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/condominiums",
          headers,
          payload: { name: "Nova", unitCount: 2 }
        })
      ).statusCode
    ).toBe(403);
    expect(createForUser).not.toHaveBeenCalled();
    destinations = ["alameda", "bosque"];
    expect((await get("/v1/chat/bootstrap")).json().condominiumId).toBe("alameda");
    expect((await get("/v1/chat/condominiums")).json().condominiums).toHaveLength(2);
    expect((await get("/v1/condominiums/bosque/history")).statusCode).toBe(200);
    destinations = [];
    expect((await get("/v1/chat/bootstrap")).statusCode).toBe(401);
  } finally {
    await app.close();
  }
});
