import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import {
  createLargeDocumentApiFixture,
  largeFixtureAdvisor,
  largeFixtureChat,
  largeFixtureCondominium,
  largeFixtureOtherChat,
  largeFixtureOtherCondominium,
  largeFixtureUser,
  largeFixtureHash
} from "../fixtures/large-document-api.js";
const fixtures: Awaited<ReturnType<typeof createLargeDocumentApiFixture>>[] = [];
async function fixture(options: Parameters<typeof createLargeDocumentApiFixture>[0] = {}) {
  const f = await createLargeDocumentApiFixture(options);
  fixtures.push(f);
  return f;
}
afterEach(async () => {
  for (const f of fixtures.splice(0)) await f.close();
});

describe("Spec 086 — ingresso conectado de original grande", () => {
  it("AC-8624: membro envia novo original sem pré-cadastrar hash, com recibo único", async () => {
    const f = await fixture({ admissionMode: "authorized_member" });
    f.state.originals.length = 0;
    const response = await f.app.inject({
      method: "POST",
      url: f.url,
      headers: f.headers(),
      payload: f.stream()
    });
    expect(response.statusCode, response.body).toBe(202);
    expect(f.state.writes).toBe(1);
    expect(response.json().documentVersionId).toBeTruthy();
  });
  it("capacidade não retorna sucesso se a permissão revogar durante consulta da política", async () => {
    let revoke = () => {};
    const f = await fixture({ onPolicyRead: () => revoke() });
    revoke = () => {
      f.state.active = false;
    };
    const response = await f.app.inject({
      url: f.url + "/upload-capabilities",
      headers: { "x-development-user-id": largeFixtureUser }
    });
    expect(response.statusCode, response.body).toBe(403);
    expect(response.json()).not.toHaveProperty("maximumPdfBytes");
    expect(f.state.writes).toBe(0);
  });
  it("admite binário, conserva original e mantém páginas sem OCR fora da consulta", async () => {
    const f = await fixture();
    const requestId = randomUUID();
    const capability = await f.app.inject({
      url: f.url + "/upload-capabilities",
      headers: { "x-development-user-id": largeFixtureUser }
    });
    expect(capability.statusCode).toBe(200);
    expect(capability.json()).toMatchObject({
      maximumPdfBytes: 160 * 1024 * 1024,
      largePdf: { status: "available" }
    });
    const response = await f.app.inject({
      method: "POST",
      url: f.url,
      headers: f.headers(requestId),
      payload: f.stream()
    });
    expect(response.statusCode, response.body).toBe(202);
    const uploaded = response.json();
    expect(uploaded.documentVersionId).toBeTruthy();
    expect(f.state.writes).toBe(1);
    await expect
      .poll(async () => (await f.repository.listAuthorized(f.context))[0]?.processingStatus)
      .toBe("needs_review");
    const original = await f.app.inject({
      url: `${f.url}/${uploaded.documentVersionId}/file`,
      headers: { "x-development-user-id": largeFixtureUser }
    });
    expect(original.statusCode).toBe(200);
    expect(largeFixtureHash(original.rawPayload)).toBe(largeFixtureHash(f.content));
    expect(
      (
        await f.app.inject({
          url: `/v1/condominiums/${largeFixtureOtherCondominium}/documents/${uploaded.documentVersionId}/file`,
          headers: { "x-development-user-id": largeFixtureUser }
        })
      ).statusCode
    ).toBe(404);
    expect(
      await f.memory.index.findAuthorizedCandidates(f.context, {
        query: "Synthetic",
        limit: 100,
        minimumQualityScore: 0,
        asOf: new Date()
      })
    ).toEqual([]);
    const receipt = await f.app.inject({
      url: `${f.url}/uploads/${requestId}/receipt?chatId=${largeFixtureChat}`,
      headers: { "x-development-user-id": largeFixtureUser }
    });
    expect(receipt.statusCode, receipt.body).toBe(200);
    expect(receipt.json()).toMatchObject({ status: "confirmed", upload: uploaded });
    await expect.poll(() => f.stagingEntries()).toEqual([]);
  }, 30_000);
  it("replay e ACK perdido conservam documento, versão e único original", async () => {
    const f = await fixture({ processing: false }),
      requestId = randomUUID();
    const first = await f.app.inject({
      method: "POST",
      url: f.url,
      headers: f.headers(requestId),
      payload: f.stream()
    });
    expect(first.statusCode, first.body).toBe(202);
    const replay = await f.app.inject({
      method: "POST",
      url: f.url,
      headers: f.headers(requestId),
      payload: f.stream()
    });
    expect(replay.statusCode, replay.body).toBe(202);
    expect(replay.json()).toEqual(first.json());
    expect(f.state.writes).toBe(1);
    expect(
      (
        await f.journal.list({
          kind: "chat",
          userId: largeFixtureUser,
          condominiumId: largeFixtureCondominium,
          chatId: largeFixtureChat
        })
      ).entries
    ).toHaveLength(1);
  }, 30_000);
  it("default desabilitado e falta de sessão/permissão são negados antes do staging", async () => {
    const disabled = await fixture({ enabled: false });
    const response = await disabled.app.inject({
      method: "POST",
      url: disabled.url,
      headers: disabled.headers(),
      payload: disabled.stream()
    });
    expect(response.statusCode).toBe(413);
    expect(disabled.state.writes).toBe(0);
    const f = await fixture();
    const anonymous = { ...f.headers() };
    delete (anonymous as Record<string, string>)["x-development-user-id"];
    expect(
      (
        await f.app.inject({
          method: "POST",
          url: f.url,
          headers: anonymous,
          payload: Buffer.from("%PDF-")
        })
      ).statusCode
    ).toBe(401);
    expect(
      (
        await f.app.inject({
          method: "POST",
          url: f.url,
          headers: { ...f.headers(), "x-development-user-id": largeFixtureAdvisor },
          payload: Buffer.from("%PDF-")
        })
      ).statusCode
    ).toBe(403);
    expect(f.state.writes).toBe(0);
    expect(await f.stagingEntries()).toEqual([]);
  });
  it("EOF/hash inválidos e memória insuficiente não criam original", async () => {
    const f = await fixture();
    const truncated = await f.app.inject({
      method: "POST",
      url: f.url,
      headers: f.headers(),
      payload: Buffer.from("%PDF-")
    });
    expect(truncated.statusCode, truncated.body).toBe(422);
    expect(f.state.writes).toBe(0);
    expect(await f.stagingEntries()).toEqual([]);
    const low = await fixture({ residentBytes: () => 1024 * 1024 * 1024 });
    expect(
      (
        await low.app.inject({
          method: "POST",
          url: low.url,
          headers: low.headers(),
          payload: Buffer.from("%PDF-")
        })
      ).statusCode
    ).toBe(503);
    expect(low.state.writes).toBe(0);
    expect(await low.stagingEntries()).toEqual([]);
  });
  it("prazo do ingresso limpa temporário e não mantém fila", async () => {
    const f = await fixture({ timeoutMs: 30 });
    const response = await f.app.inject({
      method: "POST",
      url: f.url,
      headers: f.headers(),
      payload: new Readable({ read() {} })
    });
    expect(response.statusCode, response.body).toBe(408);
    expect(f.state.writes).toBe(0);
    expect(await f.stagingEntries()).toEqual([]);
  }, 5000);
  it("recibo não vaza para outro tenant/chat e ausência não significa recebido", async () => {
    const f = await fixture({ processing: false }),
      requestId = randomUUID();
    const unknown = await f.app.inject({
      url: `${f.url}/uploads/${requestId}/receipt?chatId=${largeFixtureChat}`,
      headers: { "x-development-user-id": largeFixtureUser }
    });
    expect(unknown.statusCode).toBe(202);
    expect(unknown.json().status).toBe("unconfirmed");
    await f.app.inject({
      method: "POST",
      url: f.url,
      headers: f.headers(requestId),
      payload: f.stream()
    });
    const other = await f.app.inject({
      url: `/v1/condominiums/${largeFixtureOtherCondominium}/documents/uploads/${requestId}/receipt?chatId=${largeFixtureOtherChat}`,
      headers: { "x-development-user-id": largeFixtureUser }
    });
    expect(other.statusCode).toBe(202);
    expect(other.json()).not.toHaveProperty("upload");
    expect(
      (
        await f.app.inject({
          url: `${f.url}/uploads/${requestId}/receipt?chatId=${largeFixtureOtherChat}`,
          headers: { "x-development-user-id": largeFixtureUser }
        })
      ).statusCode
    ).toBe(403);
    expect(f.state.writes).toBe(1);
  }, 30_000);
  it("mesmo ID com outros bytes aprovados conflita e não duplica o original", async () => {
    const f = await fixture({ processing: false }),
      requestId = randomUUID();
    const first = await f.app.inject({
      method: "POST",
      url: f.url,
      headers: f.headers(requestId),
      payload: f.stream()
    });
    expect(first.statusCode).toBe(202);
    const other = Buffer.from(f.content);
    other[other.length - 5000] = 121;
    f.state.originals.push({
      contentSha256: largeFixtureHash(other),
      sizeBytes: other.length,
      validUntil: new Date(Date.now() + 60_000).toISOString()
    });
    const conflict = await f.app.inject({
      method: "POST",
      url: f.url,
      headers: f.headers(requestId),
      payload: f.stream(other)
    });
    expect(conflict.statusCode, conflict.body).toBe(409);
    expect(f.state.writes).toBe(1);
    expect(await f.repository.listAuthorized(f.context)).toHaveLength(1);
  }, 30_000);
  it.each(["membership", "approval", "revision"] as const)(
    "revogação de %s no EOF impede persistência",
    async (kind) => {
      let revoke = () => {};
      const f = await fixture({
        processing: false,
        onPolicyRead: (count) => {
          if (count === 3) revoke();
        }
      });
      revoke = () => {
        if (kind === "membership") f.state.active = false;
        else if (kind === "approval") f.state.originals.length = 0;
        else f.state.revision = "synthetic-v2";
      };
      const response = await f.app.inject({
        method: "POST",
        url: f.url,
        headers: f.headers(),
        payload: f.stream()
      });
      expect(response.statusCode, response.body).toBe(403);
      expect(f.state.writes).toBe(0);
      expect(await f.stagingEntries()).toEqual([]);
    }
  );
  it("uma única admissão atende instâncias de app no mesmo processo e tenants diferentes sem fila", async () => {
    const first = await fixture({ processing: false }),
      second = await fixture({ processing: false });
    const input = new Readable({ read() {} });
    const started = first.app.inject({
      method: "POST",
      url: first.url,
      headers: first.headers(),
      payload: input
    });
    await expect.poll(() => first.state.policyReads).toBeGreaterThanOrEqual(2);
    const busy = await second.app.inject({
      method: "POST",
      url: `/v1/condominiums/${largeFixtureOtherCondominium}/documents`,
      headers: second.headers(randomUUID(), largeFixtureOtherCondominium),
      payload: Buffer.from("%PDF-")
    });
    expect(busy.statusCode, busy.body).toBe(503);
    expect(second.state.policyReads).toBe(0);
    expect(second.state.writes).toBe(0);
    input.push(first.content);
    input.push(null);
    expect((await started).statusCode).toBe(202);
  }, 30_000);
});
