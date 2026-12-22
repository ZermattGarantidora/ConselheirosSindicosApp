/// <reference types="vite/client" />
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { AdminInvites } from "./AdminInvites.js";
import { VerifyAccountEmail } from "./VerifyAccountEmail.js";
import { HolderReturn } from "./HolderReturn.js";
import { App } from "./App.js";
import { getInitialAppearance } from "./appearance.js";
import "./styles.css";

document.documentElement.dataset.theme = getInitialAppearance();
const rootElement = document.getElementById("root");

if (rootElement === null) {
  throw new Error("Elemento raiz da aplicação não encontrado.");
}

const root = createRoot(rootElement);
function renderEntry() {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  const verification = fragment.get("verify_email") ?? url.searchParams.get("verify_email");
  const resetToken = fragment.get("reset_password") ?? url.searchParams.get("reset_password");
  const showHolderReturn = url.pathname === "/titular" || Boolean(resetToken);
  if (verification || resetToken) {
    window.history.replaceState(null, "", "/titular");
  }

  root.render(
    <StrictMode>
      {verification ? (
        <VerifyAccountEmail key={verification} token={verification} />
      ) : url.pathname === "/titular/convites" ? (
        <AdminInvites />
      ) : showHolderReturn ? (
        <HolderReturn
          key={resetToken ?? "login"}
          resetToken={resetToken}
          invitationId={url.searchParams.get("convite")}
        />
      ) : (
        <App />
      )}
    </StrictMode>
  );
}
window.addEventListener("hashchange", renderEntry);
renderEntry();
