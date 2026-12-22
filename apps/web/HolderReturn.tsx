import { useEffect, useState, type FormEvent } from "react";

type Step =
  | "resend"
  | "enroll"
  | "backup"
  | "register"
  | "login"
  | "factor"
  | "request"
  | "reset"
  | "session";

export function HolderReturn({
  resetToken,
  invitationId
}: {
  resetToken: string | null;
  invitationId: string | null;
}) {
  const [step, setStep] = useState<Step>(resetToken ? "reset" : "login");
  const [setupSecret, setSetupSecret] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [challenge, setChallenge] = useState("");
  const [recognizedDevice, setRecognizedDevice] = useState(false);
  const [canIssue, setCanIssue] = useState(false);
  const [qualified, setQualified] = useState(false);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(!resetToken);

  async function readSession(signal?: AbortSignal) {
    const response = await fetch("/v1/auth/session", {
      cache: "no-store",
      credentials: "same-origin",
      ...(signal ? { signal } : {})
    });
    if (response.status === 401) return false;
    if (!response.ok) throw Error();
    const { user } = await response.json();
    if (typeof user?.userId !== "string" || !user.userId) throw Error();
    const security = await fetch("/v1/auth/security", {
      cache: "no-store",
      credentials: "same-origin",
      ...(signal ? { signal } : {})
    });
    if (!security.ok) throw Error();
    const status = await security.json();
    if (status.emailVerified !== true || status.mfaEnabled !== true) return false;
    setRecognizedDevice(false);
    const device = await fetch("/v1/access/session", {
      cache: "no-store",
      credentials: "same-origin",
      ...(signal ? { signal } : {})
    });
    if (device.ok) setRecognizedDevice((await device.json()).userId === user.userId);
    const holder = await fetch("/v1/chat/bootstrap", {
      headers: { "x-alvitra-session": "holder" },
      cache: "no-store",
      credentials: "same-origin",
      ...(signal ? { signal } : {})
    });
    const permission = await fetch("/v1/admin/invitations/access", {
      cache: "no-store",
      credentials: "same-origin",
      ...(signal ? { signal } : {})
    });
    setCanIssue(
      permission.ok &&
        permission.headers.get("content-type")?.includes("application/json") === true &&
        (await permission.json()).allowed === true
    );
    setQualified(holder.ok);
    setName(user.displayName || user.email);
    setStep("session");
    return true;
  }

  useEffect(() => {
    if (invitationId) setPending(false);
    if (resetToken || invitationId) return;
    const controller = new AbortController();
    void readSession(controller.signal)
      .catch(() => {
        if (!controller.signal.aborted) setMessage("Não foi possível consultar a sessão.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, [resetToken, invitationId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    const path = {
      resend: "verify-email/request",
      enroll: "mfa/enable",
      backup: "logout",
      register: "register",
      login: "login",
      factor: invitationId ? "activation/complete" : "mfa/challenge",
      request: "password-reset/request",
      reset: "password-reset/confirm",
      session: "logout"
    }[step];
    const body =
      step === "factor"
        ? invitationId
          ? {
              invitationId,
              challengeId: challenge,
              factor: values.get("code"),
              attempt: values.get("activation")
            }
          : { challengeId: challenge, code: values.get("code") }
        : step === "reset"
          ? { token: resetToken, password: values.get("password") }
          : Object.fromEntries(values);
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/v1/auth/" + path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "content-type": "application/json",
          ...(step === "register" || step === "resend"
            ? { "x-alvitra-registration": "invited", "x-alvitra-invite": invitationId ?? "" }
            : {})
        },
        body: JSON.stringify(body)
      });
      if (!response.ok) throw Error();
      if (step === "register") {
        if (response.status !== 202 || (await response.json()).verificationRequired !== true)
          throw Error();
        setStep("login");
        setMessage("Confirme seu e-mail e depois reabra o link do convite.");
      } else if (step === "login") {
        if (response.status !== 202) {
          if (response.status === 200 && invitationId) {
            const security = await fetch("/v1/auth/security", {
              credentials: "same-origin",
              cache: "no-store"
            });
            const status = security.ok ? await security.json() : {};
            if (
              status.emailVerified === true &&
              status.mfaEnabled === false &&
              status.mfaEnrollmentAvailable === true
            ) {
              const setup = await fetch("/v1/auth/mfa/setup", {
                method: "POST",
                credentials: "same-origin",
                cache: "no-store"
              });
              const enrollment = setup.ok ? await setup.json() : {};
              if (typeof enrollment.secret === "string" && enrollment.secret.length > 0) {
                setSetupSecret(enrollment.secret);
                setStep("enroll");
                return;
              }
            }
          }
          await fetch("/v1/auth/logout", { method: "POST", credentials: "same-origin" });
          throw Error();
        }
        const data = await response.json();
        if (data.mfaRequired !== true || typeof data.challengeId !== "string") throw Error();
        setChallenge(data.challengeId);
        setStep("factor");
      } else if (step === "enroll") {
        const result = await response.json();
        if (
          !Array.isArray(result.recoveryCodes) ||
          !result.recoveryCodes.length ||
          !result.recoveryCodes.every((code: unknown) => typeof code === "string")
        )
          throw Error();
        setSetupSecret("");
        setRecoveryCodes(result.recoveryCodes);
        setStep("backup");
      } else if (step === "backup") {
        setRecoveryCodes([]);
        setStep("login");
        setMessage("Entre novamente para usar seu convite com o segundo fator.");
      } else if (step === "factor") {
        if (!(await readSession())) throw Error();
        setChallenge("");
      } else {
        setStep("login");
        if (step === "resend")
          setMessage("Se a conta puder ser verificada, enviaremos as instruções.");
        if (step === "request")
          setMessage("Se a conta puder ser recuperada, enviaremos as instruções.");
        if (step === "reset") setMessage("Senha atualizada. Entre com a nova senha.");
      }
    } catch {
      if (step === "factor") {
        setChallenge("");
        setStep("login");
        setMessage("Não foi possível concluir. Entre novamente para obter outro desafio.");
      } else {
        setMessage("Não foi possível concluir. Confira os dados e tente novamente.");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="login-page">
      <form key={step} className="login-card" onSubmit={submit}>
        <h1>
          {
            {
              resend: "Reenviar confirmação de e-mail",
              enroll: "Configurar autenticador",
              backup: "Guardar códigos de recuperação",
              register: "Criar minha conta",
              login: "Entrar na minha conta",
              factor: "Verificar segundo fator",
              request: "Recuperar senha",
              reset: "Definir nova senha",
              session: "Conta autenticada"
            }[step]
          }
        </h1>
        {step === "register" && (
          <label>
            Nome
            <input name="displayName" autoComplete="name" required />
          </label>
        )}
        {(step === "register" || step === "login" || step === "request" || step === "resend") && (
          <label>
            E-mail
            <input type="email" name="email" autoComplete="username" required />
          </label>
        )}
        {(step === "register" || step === "login" || step === "reset") && (
          <label>
            {step === "reset" ? "Nova senha" : "Senha"}
            <input
              type="password"
              name="password"
              autoComplete={step !== "login" ? "new-password" : "current-password"}
              required
            />
          </label>
        )}
        {step === "enroll" && (
          <p>
            Adicione esta chave ao seu aplicativo autenticador: <code>{setupSecret}</code>
          </p>
        )}
        {step === "backup" && (
          <ul>
            {recoveryCodes.map((code) => (
              <li key={code}>
                <code>{code}</code>
              </li>
            ))}
          </ul>
        )}
        {(step === "factor" || step === "enroll") && (
          <label>
            Código do segundo fator
            <input name="code" autoComplete="one-time-code" required />
          </label>
        )}
        {step === "factor" && invitationId && (
          <label>
            Código do convite
            <input name="activation" minLength={6} maxLength={6} required />
          </label>
        )}
        {step === "session" && <p>{name}</p>}
        {step === "session" && canIssue && <a href="/titular/convites">Convites de síndicos</a>}
        {step === "session" &&
          (qualified ? (
            <a href="/titular/chat">Abrir meu chat</a>
          ) : recognizedDevice ? (
            <a href="/">Abrir meu chat</a>
          ) : (
            <p>Este aparelho precisa estar vinculado à sua conta para abrir o chat.</p>
          ))}
        <button disabled={pending}>
          {
            {
              resend: "Solicitar reenvio",
              enroll: "Confirmar segundo fator",
              backup: "Guardei os códigos. Voltar ao login",
              register: "Solicitar confirmação",
              login: "Continuar",
              factor: "Verificar",
              request: "Solicitar recuperação",
              reset: "Salvar senha",
              session: "Sair da conta"
            }[step]
          }
        </button>
        {(step === "login" || step === "register") && invitationId && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setMessage("");
              setStep("resend");
            }}
          >
            Reenviar confirmação de e-mail
          </button>
        )}
        {step === "login" && invitationId && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setMessage("");
              setStep("register");
            }}
          >
            Criar minha conta
          </button>
        )}
        {step === "login" && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setMessage("");
              setStep("request");
            }}
          >
            Esqueci minha senha
          </button>
        )}
        {message && <p role="status">{message}</p>}
        <a href="/">Voltar à entrada por código</a>
      </form>
    </main>
  );
}
