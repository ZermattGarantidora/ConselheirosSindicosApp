import { createHash } from "node:crypto";
import { AccountAuthError } from "./account-auth.js";
import type { AccountActionDelivery } from "./account-action-delivery.js";

const singleAddress = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/iu;
function unavailable() {
  return new AccountAuthError(
    "temporarily_unavailable",
    "Entrega indisponível. Solicite um novo link de verificação."
  );
}

export function createResendAccountDelivery(
  env: NodeJS.ProcessEnv,
  request: typeof fetch
): AccountActionDelivery {
  const key = env.RESEND_API_KEY?.trim();
  const from = env.AUTH_EMAIL_FROM?.trim();
  const recipient = env.AUTH_EMAIL_ALLOWED_RECIPIENT?.trim().toLowerCase();
  const base = env.AUTH_PUBLIC_BASE_URL?.trim();
  if (
    !key ||
    !/^[!-~]+$/u.test(key) ||
    !from ||
    !singleAddress.test(from) ||
    !recipient ||
    !singleAddress.test(recipient) ||
    !base ||
    !URL.canParse(base)
  )
    throw new Error("Configuração de entrega Resend incompleta ou inválida.");
  const origin = new URL(base);
  if (origin.protocol !== "https:" || (base !== origin.origin && base !== origin.origin + "/"))
    throw new Error("Configure a origem HTTPS canônica da Alvitra.");

  return {
    channel: "external_email",
    // Homologação da entrega restrita a um destinatário.
    mfaEnrollmentAvailable: false,
    async deliver(action) {
      if (action.email.toLowerCase() !== recipient) throw unavailable();
      const verify = action.purpose === "verify_email";
      const url = new URL("/titular", origin);
      url.hash = new URLSearchParams({
        [verify ? "verify_email" : "reset_password"]: action.token
      }).toString();
      const title = verify ? "Confirme seu e-mail na Alvitra" : "Redefina sua senha na Alvitra";
      try {
        const res = await request("https://api.resend.com/emails", {
          method: "POST",
          redirect: "error",
          credentials: "omit",
          signal: AbortSignal.timeout(5000),
          headers: {
            authorization: "Bearer " + key,
            "content-type": "application/json",
            "idempotency-key": createHash("sha256")
              .update(action.purpose + ":" + action.token)
              .digest("hex")
          },
          body: JSON.stringify({
            from,
            to: [recipient],
            subject: title,
            text: title + " pelo link abaixo.\n\n" + url.href
          })
        });
        if (!res.ok) {
          await res.body?.cancel();
          throw unavailable();
        }
        const receipt = await res.json();
        if (typeof receipt?.id !== "string" || !receipt.id.trim()) throw unavailable();
        return {};
      } catch {
        throw unavailable();
      }
    }
  };
}
