import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import type { FastifyInstance } from "fastify";
import { build } from "vite";
import react from "@vitejs/plugin-react";

export type SyntheticBrowserRequest = {
  url(): string;
  method(): string;
  headers(): Record<string, string>;
  postDataBuffer(): Buffer | null;
};
type FixtureRoute = {
  request(): SyntheticBrowserRequest;
  abort(): Promise<void>;
  continue(): Promise<void>;
  fulfill(value: unknown): Promise<void>;
};

export async function injectSyntheticRequest(
  app: Pick<FastifyInstance, "inject">,
  request: SyntheticBrowserRequest
) {
  const url = new URL(request.url());
  const payload = request.postDataBuffer();
  return app.inject({
    method: request.method() as "GET" | "POST",
    url: url.pathname + url.search,
    headers: request.headers(),
    ...(payload ? { payload } : {})
  });
}

/** Exercita componentes e API reais por injeção, sem sockets ou serviços externos. */
export async function serveSyntheticBrowser(
  context: {
    route(pattern: string, handler: (route: FixtureRoute) => Promise<void>): Promise<void>;
  },
  app: Pick<FastifyInstance, "inject">,
  directory: string,
  external: string[]
): Promise<void> {
  const assets = resolve(directory, "dist");
  await build({
    configFile: false,
    envDir: false,
    root: directory,
    plugins: [react()],
    cacheDir: resolve(directory, "vite-cache"),
    build: { outDir: assets, emptyOutDir: false }
  });
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (["blob:", "data:"].includes(url.protocol)) return route.continue();
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname.startsWith("/v1/")) {
      const response = await injectSyntheticRequest(app, request);
      const headers = Object.fromEntries(
        Object.entries(response.headers)
          .filter(([, value]) => value !== undefined)
          .map(([key, value]) => [key, Array.isArray(value) ? value.join(", ") : String(value)])
      );
      return route.fulfill({ status: response.statusCode, headers, body: response.rawPayload });
    }
    const file = resolve(assets, url.pathname === "/" ? "index.html" : `.${url.pathname}`);
    assert(file.startsWith(assets + sep));
    const contentType =
      (
        {
          ".html": "text/html",
          ".js": "application/javascript",
          ".css": "text/css",
          ".svg": "image/svg+xml"
        } as Record<string, string>
      )[extname(file)] ?? "application/octet-stream";
    try {
      return route.fulfill({ contentType, body: await readFile(file) });
    } catch {
      return route.fulfill({ status: 404, body: "" });
    }
  });
}
