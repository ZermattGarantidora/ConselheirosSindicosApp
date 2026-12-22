import { useState } from "react";

export function VerifyAccountEmail({ token }: { token: string }) {
  const [status, setStatus] = useState<"ready" | "pending" | "done" | "error">("ready");
  async function confirm() {
    setStatus("pending");
    try {
      const response = await fetch("/v1/auth/verify-email/confirm", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token })
      });
      setStatus(response.ok ? "done" : "error");
    } catch {
      setStatus("error");
    }
  }
  return (
    <main className="login-page">
      <section className="login-card">
        <h1>Confirmar e-mail</h1>
        {status === "done" ? (
          <>
            <p>E-mail confirmado.</p>
            <a href="/titular">Entrar na minha conta</a>
          </>
        ) : (
          <>
            <button onClick={confirm} disabled={status === "pending"}>
              Confirmar meu e-mail
            </button>
            {status === "error" && (
              <p role="status">Não foi possível confirmar. Confira a validade do link.</p>
            )}
          </>
        )}
      </section>
    </main>
  );
}
