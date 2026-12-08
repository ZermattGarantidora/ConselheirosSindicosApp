// Allow the application's own disposable HTTP harness; external providers stay blocked.
const localTransport = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (
    !["http:", "https:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
  )
    throw new Error("External transport is disabled in the real-pilot local suite.");
  return localTransport(input, { ...init, redirect: "error" });
};
