import { EventEmitter } from "node:events";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createLibreOfficeWordRenderer,
  executePreviewCommand,
  previewProcessEnvironment
} from "../../apps/api/documents/libreoffice-word-pdf.js";
import {
  WordPdfPreviewError,
  maximumPreviewPdfBytes
} from "../../apps/api/documents/word-pdf-preview.js";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));
const folders: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});
const pdf = Buffer.from("%PDF-1.7\nFICTICIO\n%%EOF");
const source = Buffer.from(
  "FICTICIO - only renderer filesystem plumbing, safety tested separately"
);

describe("AC-2013: conversor local isolado por execução", () => {
  it("preserva entrada, cria perfil exclusivo, exporta todas as páginas e apaga temporários", async () => {
    const root = await mkdtemp(join(tmpdir(), "alvitra-preview-test-"));
    folders.push(root);
    const execute = vi.fn(async (binary: string, args: readonly string[], directory: string) => {
      expect(binary).toBe("/synthetic/soffice");
      expect(args).toContain("--headless");
      expect(args.join(" ")).not.toContain("PageRange");
      expect(args.join(" ")).toContain('"PDFViewSelection"');
      expect(await readFile(join(directory, "source.docx"))).toEqual(source);
      expect(
        await readFile(join(directory, "profile/user/registrymodifications.xcu"), "utf8")
      ).toContain("MacroSecurityLevel");
      await writeFile(join(directory, "source.pdf"), pdf);
    });
    const render = createLibreOfficeWordRenderer({
      binary: "/synthetic/soffice",
      temporaryRoot: root,
      execute
    });
    expect(await render(source)).toEqual(pdf);
    expect(await render(source)).toEqual(pdf);
    expect(execute.mock.calls[0]![2]).not.toBe(execute.mock.calls[1]![2]);
    expect(await readdir(root)).toEqual([]);
  });
  it.each(["missing", "invalid", "oversized", "failed", "timeout"])(
    "limpa temporários em %s",
    async (mode) => {
      const root = await mkdtemp(join(tmpdir(), "alvitra-preview-test-"));
      folders.push(root);
      const render = createLibreOfficeWordRenderer({
        temporaryRoot: root,
        execute: async (_binary, _args, directory) => {
          if (mode === "failed") throw new Error("private failure detail");
          if (mode === "timeout") throw new WordPdfPreviewError("timeout");
          if (mode === "invalid") await writeFile(join(directory, "source.pdf"), "not PDF");
          if (mode === "oversized")
            await writeFile(
              join(directory, "source.pdf"),
              Buffer.alloc(maximumPreviewPdfBytes + 1)
            );
        }
      });
      await expect(render(source)).rejects.toBeInstanceOf(WordPdfPreviewError);
      expect(await readdir(root)).toEqual([]);
    }
  );
  it("não herda credenciais nem configurações da aplicação", () => {
    vi.stubEnv("ALVITRA_PREVIEW_TEST_SECRET", "synthetic-test-only");
    const environment = previewProcessEnvironment("/temporary");
    expect(environment).not.toHaveProperty("ALVITRA_PREVIEW_TEST_SECRET");
    for (const key of [
      "DATABASE_URL",
      "ACCESS_CODE_SECRET",
      "OPENAI_API_KEY",
      "NODE_OPTIONS",
      "HTTP_PROXY"
    ])
      expect(environment).not.toHaveProperty(key);
    expect(environment.HOME).toBe("/temporary");
  });
  it.each(["success", "exit", "error", "timeout"])("encerra processo e timer: %s", async (mode) => {
    vi.useFakeTimers();
    const child = Object.assign(new EventEmitter(), { pid: 424242, kill: vi.fn() });
    child.kill.mockImplementation(() => {
      child.emit("close", null);
      return true;
    });
    vi.spyOn(process, "kill").mockImplementation(() => {
      child.emit("close", null);
      return true;
    });
    vi.mocked(spawn).mockReturnValue(child as unknown as ReturnType<typeof spawn>);
    const running = executePreviewCommand("/synthetic/soffice", ["--headless"], "/temporary");
    const result =
      mode === "success"
        ? expect(running).resolves.toBeUndefined()
        : expect(running).rejects.toMatchObject({
            reason: mode === "timeout" ? "timeout" : "unavailable"
          });
    if (mode === "timeout") await vi.advanceTimersByTimeAsync(45_000);
    else if (mode === "error") child.emit("error", new Error("synthetic process error"));
    else child.emit("close", mode === "success" ? 0 : 1);
    await result;
    expect(vi.getTimerCount()).toBe(0);
    expect(spawn).toHaveBeenLastCalledWith(
      "/synthetic/soffice",
      ["--headless"],
      expect.objectContaining({ shell: false, windowsHide: true, stdio: "ignore" })
    );
  });
});
