import { useEffect, useState, type FormEvent } from "react";
export function AdminInvites() {
  const [allowed, setAllowed] = useState(false),
    [pending, setPending] = useState(false),
    [message, setMessage] = useState("");
  const [issued, setIssued] = useState<{ invitationId: string; code: string }>();
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/v1/admin/invitations/access", {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal
    })
      .then(async (r) => setAllowed(r.ok && (await r.json()).allowed === true))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>, revoke: boolean) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    setPending(true);
    setMessage("");
    setIssued(undefined);
    try {
      const response = await fetch(
        revoke
          ? "/v1/admin/invitations/" + encodeURIComponent(String(data.get("id"))) + "/revoke"
          : "/v1/admin/invitations",
        {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            "content-type": "application/json",
            "x-alvitra-invite-action": revoke ? "revoke" : "issue"
          },
          body: JSON.stringify(
            revoke ? {} : { email: data.get("email"), condominiumId: data.get("condominiumId") }
          )
        }
      );
      if (!response.ok) throw Error();
      if (revoke) setMessage("Convite revogado.");
      else setIssued(await response.json());
    } catch {
      setMessage("Não foi possível concluir. Confira o destino e sua sessão.");
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="login-page">
      <section className="login-card">
        <h1>Convites de síndicos</h1>
        {allowed ? (
          <>
            <form onSubmit={(e) => submit(e, false)}>
              <label>
                E-mail do convidado
                <input name="email" type="email" required />
              </label>
              <label>
                Identificador do condomínio
                <input name="condominiumId" required />
              </label>
              <button disabled={pending}>Pré-autorizar convite</button>
            </form>
            {issued && (
              <p>
                Convite válido por 24 horas.{" "}
                <a href={"/titular?convite=" + issued.invitationId}>Link do convidado</a> · Código
                individual <output>{issued.code}</output>
              </p>
            )}
            <form onSubmit={(e) => submit(e, true)}>
              <label>
                Identificador do convite
                <input name="id" required />
              </label>
              <button disabled={pending}>Revogar convite</button>
            </form>
          </>
        ) : (
          <a href="/titular">Entrar com MFA administrativo</a>
        )}
        {message && <p role="status">{message}</p>}
      </section>
    </main>
  );
}
