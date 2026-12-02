import { spawn } from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  assertPreviewPdf,
  maximumPreviewPdfBytes,
  WordPdfPreviewError,
  type WordPdfRenderer
} from "./word-pdf-preview.js";

type Command = (binary: string, args: readonly string[], directory: string) => Promise<void>;

export const previewProcessEnvironment = (directory: string): NodeJS.ProcessEnv => ({
  PATH: process.env.PATH,
  ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
  HOME: directory,
  USERPROFILE: directory,
  TMP: directory,
  TEMP: directory,
  TMPDIR: directory,
  XDG_CONFIG_HOME: join(directory, "config"),
  XDG_CACHE_HOME: join(directory, "cache"),
  LANG: "C.UTF-8",
  SAL_DISABLE_OPENCL: "1"
});

export const executePreviewCommand: Command = async (binary, args, directory) => {
  await new Promise<void>((accept, reject) => {
    const child = spawn(binary, [...args], {
      cwd: directory,
      env: previewProcessEnvironment(directory),
      shell: false,
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: "ignore"
    });
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      try {
        if (process.platform !== "win32" && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        /* The process may have exited just before the deadline. */
      }
    }, 45_000);
    child.once("error", () => {
      clearTimeout(timer);
      reject(new WordPdfPreviewError("unavailable"));
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (expired) reject(new WordPdfPreviewError("timeout"));
      else if (code !== 0) reject(new WordPdfPreviewError("unavailable"));
      else accept();
    });
  });
};

export function createLibreOfficeWordRenderer(
  options: Readonly<{ binary?: string; execute?: Command; temporaryRoot?: string }> = {}
): WordPdfRenderer {
  const binary =
    options.binary ??
    process.env.ALVITRA_LIBREOFFICE_PATH ??
    resolve(".local/document-preview-runtime/soffice");
  const execute = options.execute ?? executePreviewCommand;
  const root = resolve(options.temporaryRoot ?? tmpdir());
  return async (content) => {
    const directory = await mkdtemp(join(root, "alvitra-word-preview-"));
    // This exact, newly-created child is the only directory eligible for recursive cleanup.
    if (dirname(directory) !== root) throw new WordPdfPreviewError("unavailable");
    try {
      const profile = join(directory, "profile");
      await mkdir(join(profile, "user"), { recursive: true, mode: 0o700 });
      await writeFile(
        join(profile, "user", "registrymodifications.xcu"),
        '<?xml version="1.0" encoding="UTF-8"?>' +
          '<oor:items xmlns:oor="http://openoffice.org/2001/registry">' +
          '<item oor:path="/org.openoffice.Office.Common/Security/Scripting">' +
          '<prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>' +
          '<item oor:path="/org.openoffice.Office.Common/Load">' +
          '<prop oor:name="UpdateDocMode" oor:op="fuse"><value>0</value></prop></item></oor:items>',
        { mode: 0o600 }
      );
      const source = join(directory, "source.docx");
      await writeFile(source, content, { mode: 0o600 });
      await execute(
        binary,
        [
          `-env:UserInstallation=${pathToFileURL(profile).href}`,
          "--headless",
          "--nologo",
          "--nodefault",
          "--norestore",
          "--nolockcheck",
          "--convert-to",
          'pdf:writer_pdf_Export:{"ExportFormFields":{"type":"boolean","value":"false"},"PDFViewSelection":{"type":"long","value":"3"},"UseTaggedPDF":{"type":"boolean","value":"true"}}',
          "--outdir",
          directory,
          source
        ],
        directory
      );
      const file = join(directory, "source.pdf");
      const metadata = await lstat(file);
      if (!metadata.isFile() || metadata.size > maximumPreviewPdfBytes)
        throw new WordPdfPreviewError("invalid");
      const pdf = await readFile(file);
      assertPreviewPdf(pdf);
      return pdf;
    } catch (error) {
      if (error instanceof WordPdfPreviewError) throw error;
      throw new WordPdfPreviewError("unavailable");
    } finally {
      await rm(directory, { recursive: true, force: true, maxRetries: 2 });
    }
  };
}
