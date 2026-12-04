import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import ts from "typescript";
import { createHostedDocumentProcessingAdapters } from "../../apps/api/documents/hosted-document-processing.js";
import { unavailableOcrAdapter } from "../../apps/api/documents/ocr-quality.js";
import { createCondominiumId } from "../../apps/api/core/condominium-scope.js";
import { createSyntheticScannedPdf } from "../fixtures/synthetic-pdfs.js";

describe("degradação local sem provedor", () => {
  it("limita o modo offline à demonstração, não libera novo cadastro e inicia chat novo com saudação segura", async () => {
    const source = await readFile("apps/web/App.tsx", "utf8");
    expect(source).toContain(
      'const offlineDemo = authMode === "development" && aiProvider === "local"'
    );
    expect(source).toMatch(
      /if \(offlineDemo && \(input.stage === "welcome" \|\| input.stage === "returning"\)\)\s*return "";/u
    );
    expect(source).toContain('offlineDemo && input.stage === "new_conversation"');
    expect(source).toContain("Como posso ajudar você agora?");
    expect(source).toContain('className="operational-notice" role="status"');
    expect(source).toContain('message.text.trim() !== ""');
    expect(source.match(/offlineDemo && setupInProgress/gu)).toHaveLength(2);
    expect(source.replace(/\s+/gu, " ")).toContain(
      "A configuração conversacional de um novo perfil está indisponível"
    );
    expect(source).not.toContain("managerName: selectedIdentity.displayName");
  });

  it.each([
    {
      name: "cadastro inicial offline",
      authMode: "development",
      aiProvider: "local",
      stage: "manager_name",
      mode: "setup",
      context: false,
      selecting: 0,
      blocked: true
    },
    {
      name: "cadastro pendente mesmo com contexto antigo",
      authMode: "development",
      aiProvider: "local",
      stage: "condominium_count",
      mode: "setup",
      context: true,
      selecting: 0,
      blocked: true
    },
    {
      name: "demonstração existente escolhida explicitamente",
      authMode: "development",
      aiProvider: "local",
      stage: "condominium_count",
      mode: "existing-conversation",
      context: true,
      selecting: 0,
      blocked: false
    },
    {
      name: "demonstração já configurada",
      authMode: "development",
      aiProvider: "local",
      stage: "complete",
      mode: "setup",
      context: true,
      selecting: 0,
      blocked: false
    },
    {
      name: "demonstração sem contexto autorizado",
      authMode: "development",
      aiProvider: "local",
      stage: "condominium_count",
      mode: "existing-conversation",
      context: false,
      selecting: 0,
      blocked: true
    },
    {
      name: "conta real não é demo offline",
      authMode: "real",
      aiProvider: "local",
      stage: "manager_name",
      mode: "setup",
      context: false,
      selecting: 0,
      blocked: false
    },
    {
      name: "provedor online não é demo offline",
      authMode: "development",
      aiProvider: "openai",
      stage: "manager_name",
      mode: "setup",
      context: false,
      selecting: 0,
      blocked: false
    },
    {
      name: "seleção pendente bloqueia só envio da demo existente",
      authMode: "development",
      aiProvider: "local",
      stage: "complete",
      mode: "setup",
      context: true,
      selecting: 1,
      blocked: false
    }
  ])("executa as guardas atuais da UI: $name", async (scenario) => {
    const source = await readFile("apps/web/App.tsx", "utf8");
    const file = ts.createSourceFile(
      "App.tsx",
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    );
    const declarations = new Map<string, string>();
    let sendDisabled: string | undefined;
    const visit = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name))
        declarations.set(node.name.text, node.initializer.getText(file));
      if (ts.isJsxOpeningElement(node) && node.tagName.getText(file) === "button") {
        const attributes = node.attributes.properties.filter(ts.isJsxAttribute);
        const className = attributes.find(
          (attribute) => attribute.name.getText(file) === "className"
        );
        if (
          className?.initializer &&
          ts.isStringLiteral(className.initializer) &&
          className.initializer.text === "send-button"
        ) {
          const disabled = attributes.find(
            (attribute) => attribute.name.getText(file) === "disabled"
          )?.initializer;
          if (disabled && ts.isJsxExpression(disabled) && disabled.expression)
            sendDisabled = disabled.expression.getText(file);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
    const bindings: Record<string, unknown> = {
      authMode: scenario.authMode,
      aiProvider: scenario.aiProvider,
      setupStage: scenario.stage,
      setupNavigationMode: scenario.mode,
      offlineDemo: undefined,
      setupInProgress: undefined,
      busy: false,
      chatDocumentUploading: false,
      runtimePending: false,
      entryPending: false,
      context: scenario.context ? { condominiumId: "fictitious-existing" } : undefined,
      documentSelectionPending: scenario.selecting,
      pendingChatDocuments: [],
      question: "Pergunta fictícia."
    };
    const evaluate = (expression: string | undefined) => {
      expect(expression).toBeTruthy();
      return new Function(...Object.keys(bindings), `return (${expression});`)(
        ...Object.values(bindings)
      ) as boolean;
    };
    bindings.offlineDemo = evaluate(declarations.get("offlineDemo"));
    bindings.setupInProgress = evaluate(declarations.get("setupInProgress"));
    expect(bindings.offlineDemo).toBe(
      scenario.authMode === "development" && scenario.aiProvider === "local"
    );
    expect(evaluate(declarations.get("composerDisabled"))).toBe(scenario.blocked);
    expect(evaluate(sendDisabled)).toBe(scenario.blocked || scenario.selecting > 0);
  });

  it("servidor e worker nunca habilitam OCR de uploads a partir de flags", async () => {
    for (const path of ["apps/api/app/server.ts", "apps/api/worker/worker.ts"]) {
      const source = await readFile(path, "utf8");
      expect(source).not.toContain("createOpenAiOcrAdapterFromEnvironment");
      expect(source).toContain("createHostedDocumentProcessingAdapters()");
    }
    const fetch = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("OPENAI_OCR_ENABLED", "true");
    vi.stubEnv("OPENAI_OCR_API_KEY", "synthetic-test-key");
    vi.stubEnv("OPENAI_IMAGE_ANALYSIS_ENABLED", "true");
    vi.stubEnv("OPENAI_IMAGE_BILLING_CONFIRMED", "true");
    try {
      // The same zero-argument factory used by startup ignores environment flags and keys.
      const adapters = createHostedDocumentProcessingAdapters();
      expect(adapters.ocrAdapter).toBe(unavailableOcrAdapter);
      expect(adapters.imageAnalysisAdapter).toBeUndefined();
      expect(adapters.photoOcrAdapter).toBeUndefined();
      await expect(
        adapters.ocrAdapter.recognize({
          condominiumId: createCondominiumId("synthetic-offline-tenant"),
          documentVersionId: "synthetic-offline-version",
          content: createSyntheticScannedPdf(),
          expectedPageCount: 1
        })
      ).resolves.toMatchObject({ status: "unavailable" });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});
