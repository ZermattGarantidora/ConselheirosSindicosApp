import { describe, expect, it, vi } from "vitest";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import {
  createUserId,
  type AuthorizedCondominiumContext
} from "../../apps/api/identity/authorized-condominium-context.js";
import {
  createPageOcrCheckpoint,
  createResumablePageOcrWorker,
  type PageOcrBudgetControl,
  type PageOcrCheckpoint,
  type PageOcrScope
} from "../../apps/api/documents/resumable-page-ocr.js";
import type { OcrAdapter, OcrResult } from "../../apps/api/documents/ocr-quality.js";

const context: AuthorizedCondominiumContext = {
  condominiumId: createCondominiumId("synthetic"),
  userId: createUserId("uploader"),
  roleKey: "manager",
  membershipRevision: "1",
  permissions: ["document:read", "document:upload"]
};
const scope: PageOcrScope = {
  condominiumId: context.condominiumId,
  uploadedByUserId: context.userId,
  documentVersionId: "synthetic-version",
  originalSha256: "a".repeat(64)
};
const good: OcrResult = {
  status: "completed",
  pages: [
    { pageIndex: 0, extractedText: "Texto ficticio da pagina original 399", qualityScore: 0.95 }
  ]
};
// Todos os adapters deste arquivo são mocks mecânicos. Não certificam OCR visual ou financeiro.
function fixture(initial = createPageOcrCheckpoint(scope, 399, [398])) {
  let stored: PageOcrCheckpoint = structuredClone(initial);
  const repository = {
    load: vi.fn(async () => structuredClone(stored)),
    compareAndSwap: vi.fn(
      async (_scope: PageOcrScope, revision: number, next: PageOcrCheckpoint) => {
        if (stored.revision !== revision) return false;
        stored = structuredClone(next);
        return true;
      }
    )
  };
  const recognize = vi.fn<OcrAdapter["recognize"]>(async () => good);
  const renderPage = vi.fn(async () => Buffer.from("%PDF-synthetic-one-page"));
  const authorize = vi.fn(async () => true);
  const budget: PageOcrBudgetControl = { execute: vi.fn(async (_input, operation) => operation()) };
  const options = { repository, renderPage, authorize, budget, ocrAdapter: { recognize } };
  return {
    options,
    repository,
    recognize,
    renderPage,
    authorize,
    stored: () => stored,
    worker: () => createResumablePageOcrWorker(options)
  };
}

describe("Spec 086 - checkpoint OCR mecânico", () => {
  it.each(["revoke", "cancel"] as const)(
    "revalida %s após CAS reserved antes de renderizar",
    async (action) => {
      const f = fixture();
      let allowed = true;
      const abort = new AbortController();
      f.options.authorize = vi.fn(async () => allowed);
      const cas = f.repository.compareAndSwap;
      f.repository.compareAndSwap = vi.fn(async (...args) => {
        const changed = await cas(...args);
        if (changed && args[2].pages[0]?.status === "reserved") {
          if (action === "revoke") allowed = false;
          else abort.abort();
        }
        return changed;
      });
      await expect(f.worker().runNext(context, scope, abort.signal)).rejects.toMatchObject({
        code: "denied"
      });
      expect(f.renderPage).not.toHaveBeenCalled();
      expect(f.recognize).not.toHaveBeenCalled();
      expect(f.options.budget.execute).not.toHaveBeenCalled();
    }
  );
  it.each(["revoke", "cancel"] as const)(
    "revalida %s após CAS completed antes de retornar sucesso",
    async (action) => {
      const f = fixture();
      let allowed = true;
      const abort = new AbortController();
      f.options.authorize = vi.fn(async () => allowed);
      const cas = f.repository.compareAndSwap;
      f.repository.compareAndSwap = vi.fn(async (...args) => {
        const changed = await cas(...args);
        if (changed && args[2].pages[0]?.status === "completed") {
          if (action === "revoke") allowed = false;
          else abort.abort();
        }
        return changed;
      });
      await expect(f.worker().runNext(context, scope, abort.signal)).rejects.toMatchObject({
        code: "uncertain"
      });
      expect(f.stored().pages[0]?.status).toBe("completed");
      expect(f.recognize).toHaveBeenCalledTimes(1);
      allowed = true;
      await expect(f.worker().runNext(context, scope)).resolves.toEqual({ status: "finished" });
      expect(f.recognize).toHaveBeenCalledTimes(1);
      expect(f.options.budget.execute).toHaveBeenCalledTimes(1);
    }
  );
  it.each(["revoke", "cancel"] as const)(
    "revalida %s após load de checkpoint completo antes de reutilizar",
    async (action) => {
      const f = fixture();
      await f.worker().runNext(context, scope);
      let allowed = true;
      const abort = new AbortController();
      f.options.authorize = vi.fn(async () => allowed);
      const load = f.repository.load;
      f.repository.load = vi.fn(async () => {
        const checkpoint = await load();
        if (action === "revoke") allowed = false;
        else abort.abort();
        return checkpoint;
      });
      await expect(f.worker().runNext(context, scope, abort.signal)).rejects.toMatchObject({
        code: "denied"
      });
      expect(f.recognize).toHaveBeenCalledTimes(1);
      expect(f.options.budget.execute).toHaveBeenCalledTimes(1);
    }
  );

  it("cancelamento durante CAS de dispatch conserva incerteza sem chamar OCR", async () => {
    const f = fixture();
    const abort = new AbortController();
    const cas = f.repository.compareAndSwap;
    f.repository.compareAndSwap = vi.fn(async (...args) => {
      const changed = await cas(...args);
      if (changed && args[2].pages[0]?.status === "dispatched") abort.abort();
      return changed;
    });
    await expect(f.worker().runNext(context, scope, abort.signal)).rejects.toMatchObject({
      code: "uncertain"
    });
    expect(f.recognize).not.toHaveBeenCalled();
    expect(f.stored().pages[0]?.status).toBe("dispatched");
    await expect(f.worker().runNext(context, scope)).resolves.toEqual({ status: "blocked" });
    expect(f.options.budget.execute).toHaveBeenCalledTimes(1);
  });
  it("revogação durante CAS de dispatch não chama OCR", async () => {
    const f = fixture();
    let allowed = true;
    f.options.authorize = vi.fn(async () => allowed);
    const cas = f.repository.compareAndSwap;
    f.repository.compareAndSwap = vi.fn(async (...args) => {
      const changed = await cas(...args);
      if (changed && args[2].pages[0]?.status === "dispatched") allowed = false;
      return changed;
    });
    await expect(f.worker().runNext(context, scope)).rejects.toMatchObject({ code: "uncertain" });
    expect(f.recognize).not.toHaveBeenCalled();
    expect(f.stored().pages[0]?.status).toBe("dispatched");
  });
  it("preserva bytes privados entre renderização e dispatch sob mutação externa", async () => {
    const f = fixture();
    const rendered = Buffer.from("%PDF-original-page");
    const expected = Buffer.from(rendered);
    f.options.renderPage = vi.fn(async () => rendered);
    f.options.budget = {
      execute: async (_input, operation) => {
        rendered.fill(120, 5);
        return operation();
      }
    };
    f.recognize.mockImplementation(async (input) => {
      expect(input.content).toEqual(expected);
      return good;
    });
    await expect(f.worker().runNext(context, scope)).resolves.toEqual({
      status: "page_completed",
      originalPageNumber: 399
    });
    expect(f.recognize).toHaveBeenCalledTimes(1);
  });
  it("replay confirmado pelo consumo não chama adapter novamente", async () => {
    const f = fixture();
    f.options.budget = { execute: async <T>() => structuredClone(good) as T };
    await expect(f.worker().runNext(context, scope)).resolves.toEqual({
      status: "page_completed",
      originalPageNumber: 399
    });
    expect(f.recognize).not.toHaveBeenCalled();
    expect(f.stored().pages[0]?.status).toBe("completed");
  });
  it("reserva após queda e recibo concluído corrompido não executam OCR", async () => {
    const base = createPageOcrCheckpoint(scope, 399, [398]);
    const reserved = fixture({ ...base, pages: [{ pageIndex: 398, status: "reserved" }] });
    await expect(reserved.worker().runNext(context, scope)).resolves.toEqual({ status: "blocked" });
    expect(reserved.recognize).not.toHaveBeenCalled();
    const corrupt = fixture({
      ...base,
      pages: [
        {
          pageIndex: 398,
          status: "completed",
          extractedText: "texto adulterado",
          contentSha256: "0".repeat(64),
          qualityScore: 1
        }
      ]
    });
    await expect(corrupt.worker().runNext(context, scope)).rejects.toMatchObject({
      code: "invalid"
    });
    expect(corrupt.recognize).not.toHaveBeenCalled();
  });
  it("callback de consumo repetido não repete transporte", async () => {
    const f = fixture();
    f.options.budget = {
      execute: async (_input, operation) => {
        await operation();
        return operation();
      }
    };
    await expect(f.worker().runNext(context, scope)).rejects.toMatchObject({ code: "uncertain" });
    expect(f.recognize).toHaveBeenCalledTimes(1);
    await expect(f.worker().runNext(context, scope)).resolves.toEqual({ status: "blocked" });
  });
  it("valida escopo, contagem e ordem de páginas", () => {
    for (const pages of [[398, 398], [1, 0], [-1], [399]])
      expect(() => createPageOcrCheckpoint(scope, 399, pages)).toThrow();
    expect(() =>
      createPageOcrCheckpoint({ ...scope, originalSha256: "invalid" }, 399, [0])
    ).toThrow();
    expect(() => createPageOcrCheckpoint(scope, 501, [0])).toThrow();
  });
  it("nega por padrão, outro uploader/tenant e advisor antes de renderizar", async () => {
    const f = fixture();
    await expect(
      createResumablePageOcrWorker({ repository: f.repository, renderPage: f.renderPage }).runNext(
        context,
        scope
      )
    ).rejects.toMatchObject({ code: "denied" });
    for (const other of [
      { ...context, userId: createUserId("foreign") },
      { ...context, condominiumId: createCondominiumId("foreign") },
      { ...context, permissions: ["document:read"] as const }
    ])
      await expect(f.worker().runNext(other, scope)).rejects.toMatchObject({ code: "denied" });
    expect(f.renderPage).not.toHaveBeenCalled();
    expect(f.recognize).not.toHaveBeenCalled();
  });
  it("adapter ou controle de consumo ausente permanece indisponível", async () => {
    const f = fixture();
    await expect(
      createResumablePageOcrWorker({
        repository: f.repository,
        renderPage: f.renderPage,
        authorize: f.authorize
      }).runNext(context, scope)
    ).resolves.toEqual({ status: "unavailable" });
    expect(f.renderPage).not.toHaveBeenCalled();
  });
  it("preserva índice original, persiste antes do envio e retoma sem repetir", async () => {
    const f = fixture();
    f.recognize.mockImplementation(async () => {
      expect(f.stored().pages[0]?.status).toBe("dispatched");
      return good;
    });
    await expect(f.worker().runNext(context, scope)).resolves.toEqual({
      status: "page_completed",
      originalPageNumber: 399
    });
    expect(f.renderPage).toHaveBeenCalledWith(scope, 398);
    expect(f.stored().pages[0]).toMatchObject({
      pageIndex: 398,
      status: "completed",
      extractedText: good.status === "completed" ? good.pages[0]!.extractedText : ""
    });
    const resumed = createResumablePageOcrWorker({
      ...f.options,
      repository: {
        ...f.repository,
        load: async () => JSON.parse(JSON.stringify(f.stored())) as PageOcrCheckpoint
      }
    });
    await expect(resumed.runNext(context, scope)).resolves.toEqual({ status: "finished" });
    expect(f.recognize).toHaveBeenCalledTimes(1);
  });
  it("CAS concorrente admite só um trabalho", async () => {
    const f = fixture();
    const outcomes = await Promise.allSettled([
      f.worker().runNext(context, scope),
      f.worker().runNext(context, scope)
    ]);
    expect(outcomes.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(f.recognize).toHaveBeenCalledTimes(1);
  });
  it("recusa hash/escopo persistido divergente", async () => {
    const f = fixture(
      createPageOcrCheckpoint({ ...scope, originalSha256: "b".repeat(64) }, 399, [398])
    );
    await expect(f.worker().runNext(context, scope)).rejects.toMatchObject({ code: "invalid" });
    expect(f.renderPage).not.toHaveBeenCalled();
  });
  it("erro após envio bloqueia retomada sem nova reserva ou OCR", async () => {
    const f = fixture();
    f.recognize.mockRejectedValue(new Error("simulated lost response"));
    await expect(f.worker().runNext(context, scope)).rejects.toMatchObject({ code: "uncertain" });
    await expect(f.worker().runNext(context, scope)).resolves.toEqual({ status: "blocked" });
    expect(f.recognize).toHaveBeenCalledTimes(1);
    expect(f.options.budget.execute).toHaveBeenCalledTimes(1);
  });
  it("falha de persistência após OCR mantém dispatched e impede reenvio", async () => {
    const f = fixture();
    const cas = f.repository.compareAndSwap;
    f.repository.compareAndSwap = vi.fn(async (...args) =>
      args[2].pages[0]?.status === "completed" ? false : cas(...args)
    );
    await expect(f.worker().runNext(context, scope)).rejects.toMatchObject({ code: "uncertain" });
    await expect(f.worker().runNext(context, scope)).resolves.toEqual({ status: "blocked" });
    expect(f.recognize).toHaveBeenCalledTimes(1);
  });
  it("revogação antes de publicar resultado não o entrega", async () => {
    const f = fixture();
    let allowed = true;
    f.options.authorize = vi.fn(async () => allowed);
    f.recognize.mockImplementation(async () => {
      allowed = false;
      return good;
    });
    await expect(f.worker().runNext(context, scope)).rejects.toMatchObject({ code: "uncertain" });
    expect(f.stored().pages[0]).toMatchObject({ status: "dispatched" });
    expect(f.stored().pages[0]?.extractedText).toBeUndefined();
  });
  it("consumo negado não chama OCR e deixa revisão explícita", async () => {
    const f = fixture();
    f.options.budget = {
      execute: async () => {
        throw new Error("budget denied");
      }
    };
    await expect(f.worker().runNext(context, scope)).rejects.toMatchObject({ code: "uncertain" });
    expect(f.recognize).not.toHaveBeenCalled();
    expect(f.stored().pages[0]?.status).toBe("needs_review");
  });
  it.each<OcrResult>([
    { status: "unavailable", reason: "not_configured" },
    { status: "completed", pages: [] },
    { status: "completed", pages: [{ pageIndex: 1, extractedText: "texto", qualityScore: 1 }] },
    { status: "completed", pages: [{ pageIndex: 0, extractedText: "texto", qualityScore: 0.2 }] }
  ])("saída incompleta/baixa permanece revisão: %j", async (result) => {
    const f = fixture();
    f.recognize.mockResolvedValue(result);
    await expect(f.worker().runNext(context, scope)).resolves.toEqual({
      status: "needs_review",
      originalPageNumber: 399
    });
    await expect(f.worker().runNext(context, scope)).resolves.toEqual({ status: "needs_review" });
    expect(f.recognize).toHaveBeenCalledTimes(1);
  });
  it("payload acima de 4 MiB bloqueia antes do consumo e transporte", async () => {
    const f = fixture();
    f.renderPage.mockResolvedValue(Buffer.alloc(4 * 1024 * 1024 + 1));
    await expect(f.worker().runNext(context, scope)).rejects.toMatchObject({ code: "invalid" });
    expect(f.options.budget.execute).not.toHaveBeenCalled();
    expect(f.recognize).not.toHaveBeenCalled();
  });
});
