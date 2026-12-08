import http from "node:http";
import { Buffer } from "node:buffer";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Disposable synthetic probe. No app, secrets, database or external destination. */
export async function verifyLoopbackHttp() {
  const marker = "alvitra-synthetic-loopback";
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/plain" });
    response.end(marker);
  });
  try {
    await new Promise((accept, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", accept);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("probe_not_listening");
    await new Promise((accept, reject) => {
      const request = http.get(
        { hostname: "127.0.0.1", port: address.port, path: "/", timeout: 3000 },
        (response) => {
          const chunks = [];
          response.on("data", (chunk) => chunks.push(chunk));
          response.once("error", reject);
          response.once("end", () => {
            if (response.statusCode !== 200 || Buffer.concat(chunks).toString("utf8") !== marker)
              return reject(new Error("probe_response_invalid"));
            accept();
          });
        }
      );
      request.once("timeout", () => request.destroy(new Error("probe_timeout")));
      request.once("error", reject);
    });
  } finally {
    server.closeAllConnections();
    await new Promise((accept) => server.close(accept));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await verifyLoopbackHttp();
    console.log(JSON.stringify({ kind: "synthetic-loopback-probe", passed: true }));
  } catch (error) {
    console.error(
      JSON.stringify({
        kind: "synthetic-loopback-probe",
        passed: false,
        code: "test_environment_http_unavailable",
        osCode: error?.code ?? null
      })
    );
    process.exitCode = 1;
  }
}
