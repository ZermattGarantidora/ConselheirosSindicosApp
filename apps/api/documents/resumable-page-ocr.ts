import { createHash, randomUUID } from "node:crypto";

import type { AuthorizedCondominiumContext } from "../identity/authorized-condominium-context.js";
import {
  assessOcrResult,
  minimumOcrQualityScore,
  type OcrAdapter,
  type OcrResult
} from "./ocr-quality.js";

export type PageOcrScope = Readonly<{
  condominiumId: string;
  uploadedByUserId: string;
  documentVersionId: string;
  originalSha256: string;
}>;
export type PageOcrReceipt = Readonly<{
  pageIndex: number;
  status: "pending" | "reserved" | "dispatched" | "completed" | "needs_review";
  owner?: string;
  extractedText?: string;
  contentSha256?: string;
  qualityScore?: number;
}>;
export type PageOcrCheckpoint = Readonly<{
  scope: PageOcrScope;
  revision: number;
  expectedPageCount: number;
  pages: readonly PageOcrReceipt[];
}>;

/** Deve ser durável e CAS atômico no destino; Map é permitido apenas em testes. */
export interface PageOcrCheckpointRepository {
  load(scope: PageOcrScope): Promise<PageOcrCheckpoint | undefined>;
  compareAndSwap(
    scope: PageOcrScope,
    expectedRevision: number,
    next: PageOcrCheckpoint
  ): Promise<boolean>;
}

/** A composição usa reserva/recibos existentes, sem criar outro teto ou cobrar em duplicidade. */
export interface PageOcrBudgetControl {
  execute<T>(
    input: Readonly<{
      scope: PageOcrScope;
      pageIndex: number;
      payloadSha256: string;
      inputBytes: number;
    }>,
    operation: () => Promise<T>
  ): Promise<T>;
}

const sameScope = (left: PageOcrScope, right: PageOcrScope) =>
  left.condominiumId === right.condominiumId &&
  left.uploadedByUserId === right.uploadedByUserId &&
  left.documentVersionId === right.documentVersionId &&
  left.originalSha256 === right.originalSha256;

export function createPageOcrCheckpoint(
  scope: PageOcrScope,
  expectedPageCount: number,
  missingPageIndexes: readonly number[]
): PageOcrCheckpoint {
  if (
    !Number.isSafeInteger(expectedPageCount) ||
    expectedPageCount < 1 ||
    expectedPageCount > 500 ||
    !/^[a-f0-9]{64}$/u.test(scope.originalSha256) ||
    [scope.condominiumId, scope.uploadedByUserId, scope.documentVersionId].some(
      (value) => !value.trim()
    ) ||
    missingPageIndexes.some(
      (page, index) =>
        !Number.isInteger(page) ||
        page < 0 ||
        page >= expectedPageCount ||
        (index > 0 && page <= missingPageIndexes[index - 1]!)
    )
  )
    throw new Error("Checkpoint OCR inválido.");
  return Object.freeze({
    scope: Object.freeze({ ...scope }),
    revision: 0,
    expectedPageCount,
    pages: Object.freeze(
      missingPageIndexes.map((pageIndex) =>
        Object.freeze({ pageIndex, status: "pending" as const })
      )
    )
  });
}

export class PageOcrError extends Error {
  constructor(public readonly code: "denied" | "invalid" | "conflict" | "uncertain") {
    super("A leitura paginada não foi autorizada ou não foi concluída.");
    this.name = "PageOcrError";
  }
}

export function createResumablePageOcrWorker(
  options: Readonly<{
    repository: PageOcrCheckpointRepository;
    authorize?: (
      context: AuthorizedCondominiumContext,
      scope: PageOcrScope,
      pageIndex: number | undefined
    ) => Promise<boolean>;
    renderPage: (scope: PageOcrScope, originalPageIndex: number) => Promise<Buffer>;
    ocrAdapter?: OcrAdapter;
    budget?: PageOcrBudgetControl;
  }>
) {
  const authorize = options.authorize ?? (async () => false);
  async function permit(
    context: AuthorizedCondominiumContext,
    scope: PageOcrScope,
    pageIndex: number | undefined
  ) {
    let allowed = false;
    try {
      allowed = await authorize(context, scope, pageIndex);
    } catch {
      /* Falha fechada. */
    }
    if (
      context.condominiumId !== scope.condominiumId ||
      context.userId !== scope.uploadedByUserId ||
      !context.permissions.includes("document:upload") ||
      !allowed
    )
      throw new PageOcrError("denied");
  }
  async function save(
    current: PageOcrCheckpoint,
    page: PageOcrReceipt
  ): Promise<PageOcrCheckpoint> {
    const next = Object.freeze({
      ...current,
      revision: current.revision + 1,
      pages: Object.freeze(
        current.pages.map((item) =>
          item.pageIndex === page.pageIndex ? Object.freeze(page) : item
        )
      )
    });
    if (!(await options.repository.compareAndSwap(current.scope, current.revision, next)))
      throw new PageOcrError("conflict");
    return next;
  }
  return Object.freeze({
    async runNext(
      context: AuthorizedCondominiumContext,
      scope: PageOcrScope,
      signal?: AbortSignal
    ): Promise<
      Readonly<{
        status: "unavailable" | "blocked" | "finished" | "needs_review" | "page_completed";
        originalPageNumber?: number;
      }>
    > {
      const checkSignal = () => {
        if (signal?.aborted) throw new PageOcrError("denied");
      };
      const currentPermission = async (pageIndex: number | undefined) => {
        checkSignal();
        await permit(context, scope, pageIndex);
        checkSignal();
      };
      await currentPermission(undefined);
      createPageOcrCheckpoint(scope, 1, []);
      let checkpoint = await options.repository.load(scope);
      await currentPermission(undefined);
      if (
        !checkpoint ||
        !sameScope(checkpoint.scope, scope) ||
        !Number.isSafeInteger(checkpoint.revision) ||
        checkpoint.revision < 0 ||
        checkpoint.revision === Number.MAX_SAFE_INTEGER
      )
        throw new PageOcrError("invalid");
      const validated = createPageOcrCheckpoint(
        scope,
        checkpoint.expectedPageCount,
        checkpoint.pages.map((page) => page.pageIndex)
      );
      if (
        validated.pages.length !== checkpoint.pages.length ||
        checkpoint.pages.some(
          (page) =>
            !["pending", "reserved", "dispatched", "completed", "needs_review"].includes(
              page.status
            ) ||
            (page.status === "completed" &&
              (typeof page.extractedText !== "string" ||
                page.extractedText.trim().length === 0 ||
                page.extractedText.length > 120_000 ||
                page.contentSha256 !==
                  createHash("sha256").update(page.extractedText).digest("hex") ||
                !Number.isFinite(page.qualityScore) ||
                (page.qualityScore ?? 0) < minimumOcrQualityScore ||
                (page.qualityScore ?? 0) > 1))
        )
      )
        throw new PageOcrError("invalid");
      // Reserved também bloqueia após queda: não há lease que autorize repetição silenciosa.
      if (
        checkpoint.pages.some((page) => page.status === "reserved" || page.status === "dispatched")
      )
        return { status: "blocked" };
      const page = checkpoint.pages.find((item) => item.status === "pending");
      if (!page)
        return {
          status: checkpoint.pages.some((item) => item.status === "needs_review")
            ? "needs_review"
            : "finished"
        };
      if (!options.ocrAdapter || !options.budget) return { status: "unavailable" };
      await currentPermission(page.pageIndex);
      const owner = randomUUID();
      checkpoint = await save(checkpoint, { ...page, status: "reserved", owner });
      let dispatched = false;
      try {
        await currentPermission(page.pageIndex);
        const rendered = await options.renderPage(scope, page.pageIndex);
        checkSignal();
        if (
          !Buffer.isBuffer(rendered) ||
          rendered.length < 5 ||
          rendered.length > 4 * 1024 * 1024 ||
          rendered.subarray(0, 5).toString("ascii") !== "%PDF-"
        )
          throw new PageOcrError("invalid");
        const content = Buffer.from(rendered);
        const payloadSha256 = createHash("sha256").update(content).digest("hex");
        await currentPermission(page.pageIndex);
        const result = await options.budget.execute(
          { scope, pageIndex: page.pageIndex, payloadSha256, inputBytes: content.length },
          async (): Promise<OcrResult> => {
            if (dispatched) throw new PageOcrError("uncertain");
            await currentPermission(page.pageIndex);
            if (createHash("sha256").update(content).digest("hex") !== payloadSha256)
              throw new PageOcrError("invalid");
            checkpoint = await save(checkpoint!, { ...page, status: "dispatched", owner });
            dispatched = true;
            await currentPermission(page.pageIndex);
            if (createHash("sha256").update(content).digest("hex") !== payloadSha256)
              throw new PageOcrError("uncertain");
            return options.ocrAdapter!.recognize({
              condominiumId: context.condominiumId,
              documentVersionId: scope.documentVersionId,
              content,
              expectedPageCount: 1,
              ...(signal ? { signal } : {}),
              mediaType: "application/pdf"
            });
          }
        );
        await currentPermission(page.pageIndex);
        // Replay do controle de consumo pode devolver resultado sem executar o callback.
        const decision = assessOcrResult(result, 1);
        if (
          result.status !== "completed" ||
          decision.processingStatus !== "ready" ||
          result.pages[0]!.extractedText.length > 120_000
        ) {
          await save(checkpoint, { ...page, status: "needs_review", owner });
          await currentPermission(page.pageIndex);
          return { status: "needs_review", originalPageNumber: page.pageIndex + 1 };
        }
        const extractedText = result.pages[0]!.extractedText.trim();
        await save(checkpoint, {
          ...page,
          status: "completed",
          owner,
          extractedText,
          contentSha256: createHash("sha256").update(extractedText).digest("hex"),
          qualityScore: result.pages[0]!.qualityScore
        });
        await currentPermission(page.pageIndex);
        return { status: "page_completed", originalPageNumber: page.pageIndex + 1 };
      } catch (error) {
        if (dispatched) throw new PageOcrError("uncertain");
        // Sem dispatch confirmado, não libera retry automático; revisão conserva o recibo.
        try {
          await save(checkpoint, { ...page, status: "needs_review", owner });
        } catch {
          /* CAS anterior continua bloqueando. */
        }
        throw error instanceof PageOcrError ? error : new PageOcrError("uncertain");
      }
    }
  });
}
