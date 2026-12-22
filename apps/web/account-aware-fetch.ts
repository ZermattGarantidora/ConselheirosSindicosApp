export const holderChat =
  typeof window !== "undefined" && window.location.pathname === "/titular/chat";
export const accountAwareFetch: typeof globalThis.fetch = (input, init) => {
  if (!holderChat) return globalThis.fetch(input, init);
  const url = new URL(input instanceof Request ? input.url : input, window.location.href);
  if (url.origin !== window.location.origin || !url.pathname.startsWith("/v1/"))
    throw Error("Destino de conta inválido.");
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined)
  );
  headers.set("x-alvitra-session", "holder");
  return globalThis.fetch(input, { ...init, headers });
};
