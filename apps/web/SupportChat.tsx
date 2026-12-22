import { accountAwareFetch as fetch } from "./account-aware-fetch.js";
import { useEffect, useId, useRef, useState } from "react";
import {
  supportMessageLimit,
  type SupportMessage,
  type SupportPage,
  type SupportThread
} from "../shared/support-chat.js";

type Props = Readonly<{
  headers: Readonly<Record<string, string>>;
  condominiumId?: string;
  reviewer: boolean;
  onClose(): void;
}>;
export function SupportChat({ headers, condominiumId, reviewer, onClose }: Props) {
  const [threads, setThreads] = useState<readonly SupportThread[]>([]);
  const [selected, setSelected] = useState<string>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [sending, setSending] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    if (reviewer) void loadThreads();
    return () => controller.current?.abort();
  }, []);
  async function loadThreads(before?: string) {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setPending(true);
    setError("");
    try {
      const response = await fetch(
        `/v1/support/inbox${before ? `?before=${encodeURIComponent(before)}` : ""}`,
        { headers, credentials: "same-origin", cache: "no-store", signal: current.signal }
      );
      if (!response.ok) throw new Error();
      const page = (await response.json()) as SupportPage<SupportThread>;
      if (!current.signal.aborted) {
        setThreads((old) =>
          before ? [...new Map([...old, ...page.items].map((t) => [t.id, t])).values()] : page.items
        );
        setCursor(page.nextCursor);
      }
    } catch {
      if (!current.signal.aborted) setError("Não foi possível recuperar os atendimentos.");
    } finally {
      if (!current.signal.aborted) setPending(false);
    }
  }
  const endpoint = reviewer
    ? selected
      ? `/v1/support/threads/${encodeURIComponent(selected)}`
      : undefined
    : condominiumId
      ? `/v1/condominiums/${encodeURIComponent(condominiumId)}/support`
      : undefined;
  return (
    <section className="support-chat" aria-label="Chat de suporte humano">
      <header>
        <h2>Suporte humano</h2>
        <button type="button" disabled={sending} onClick={onClose}>
          Voltar à Alvitra
        </button>
      </header>
      <p>
        Conversa privada com a equipe. A resposta será dada por uma pessoa, conforme
        disponibilidade.
      </p>
      {reviewer ? (
        <>
          <button type="button" disabled={pending || sending} onClick={() => void loadThreads()}>
            Atualizar atendimentos
          </button>
          {pending ? <p role="status">Carregando atendimentos...</p> : null}
          {error ? <p role="alert">{error}</p> : null}
          {!pending && !error && !threads.length ? <p>Nenhum atendimento recebido.</p> : null}
          <nav aria-label="Atendimentos privados">
            {threads.map((t) => (
              <button
                type="button"
                key={t.id}
                aria-pressed={selected === t.id}
                disabled={sending}
                onClick={() => setSelected(t.id)}
              >
                Atendimento {t.id.slice(0, 8)} · {new Date(t.createdAt).toLocaleDateString("pt-BR")}
              </button>
            ))}
          </nav>
          {cursor ? (
            <button
              type="button"
              disabled={pending || sending}
              onClick={() => void loadThreads(cursor)}
            >
              Mais atendimentos
            </button>
          ) : null}
        </>
      ) : null}
      {endpoint ? (
        <SupportMessages
          key={endpoint}
          endpoint={endpoint}
          headers={headers}
          reviewer={reviewer}
          onSending={setSending}
        />
      ) : (
        <p>
          {reviewer
            ? "Escolha um atendimento para responder."
            : "Escolha um condomínio na conversa para falar com o suporte."}
        </p>
      )}
    </section>
  );
}
function SupportMessages({
  endpoint,
  headers,
  reviewer,
  onSending
}: Readonly<{
  endpoint: string;
  headers: Readonly<Record<string, string>>;
  reviewer: boolean;
  onSending(value: boolean): void;
}>) {
  const composerId = useId();
  const [messages, setMessages] = useState<readonly SupportMessage[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false),
    [sending, setSending] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const readController = useRef<AbortController | null>(null);
  const sendController = useRef<AbortController | null>(null);
  const attempted = useRef<{ text: string; requestId: string } | null>(null);
  const sendingNow = useRef(false);
  useEffect(() => {
    void load();
    return () => {
      readController.current?.abort();
      sendController.current?.abort();
    };
  }, []);
  async function load(after?: string) {
    readController.current?.abort();
    const current = new AbortController();
    readController.current = current;
    setPending(true);
    setError("");
    try {
      const response = await fetch(
        endpoint + (after ? `?after=${encodeURIComponent(after)}` : ""),
        { headers, credentials: "same-origin", cache: "no-store", signal: current.signal }
      );
      if (!response.ok) throw new Error();
      const page = (await response.json()) as SupportPage<SupportMessage>;
      if (!current.signal.aborted) {
        setMessages((old) =>
          after ? [...new Map([...old, ...page.items].map((m) => [m.id, m])).values()] : page.items
        );
        setCursor(page.nextCursor);
      }
    } catch {
      if (!current.signal.aborted)
        setError("Não foi possível recuperar as mensagens. Tente atualizar.");
    } finally {
      if (!current.signal.aborted) setPending(false);
    }
  }
  async function send() {
    if (sendingNow.current || !text.trim() || text.trim().length > supportMessageLimit) return;
    // Freeze an uncertain send; only an explicit retry reuses its exact key and text.
    if (attempted.current && attempted.current.text !== text.trim()) {
      setError("Tente enviar novamente a mensagem pendente antes de escrever outra.");
      return;
    }
    attempted.current ??= { text: text.trim(), requestId: crypto.randomUUID() };
    sendingNow.current = true;
    setSending(true);
    onSending(true);
    setError("");
    setNotice("");
    const current = new AbortController();
    sendController.current = current;
    const timeout = setTimeout(() => current.abort(), 30000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        signal: current.signal,
        body: JSON.stringify(attempted.current)
      });
      if (!response.ok) throw new Error();
      const body = (await response.json()) as { message: SupportMessage; durable: boolean };
      if (current.signal.aborted) return;
      setMessages((old) => [...new Map([...old, body.message].map((m) => [m.id, m])).values()]);
      attempted.current = null;
      setText("");
      setNotice(
        body.durable
          ? "Mensagem salva e enviada ao atendimento."
          : "Mensagem recebida nesta demonstração; será perdida se ela reiniciar."
      );
    } catch {
      if (sendController.current === current)
        setError(
          "Não foi possível confirmar o envio. O texto foi mantido; tente enviar novamente."
        );
    } finally {
      clearTimeout(timeout);
      sendingNow.current = false;
      setSending(false);
      onSending(false);
    }
  }
  return (
    <div className="support-conversation">
      <button type="button" disabled={pending || sending} onClick={() => void load()}>
        Atualizar mensagens
      </button>
      {pending ? <p role="status">Carregando mensagens...</p> : null}
      <ol aria-label="Mensagens do suporte">
        {messages.map((m) => (
          <li
            key={m.id}
            className={m.sender === "support" ? "support-reply" : "support-participant"}
          >
            <strong>
              {m.sender === "support"
                ? reviewer
                  ? "Você · suporte humano"
                  : "Suporte humano"
                : reviewer
                  ? "Participante"
                  : "Você"}
            </strong>
            <p>{m.text}</p>
            <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleString("pt-BR")}</time>
          </li>
        ))}
      </ol>
      {!pending && !messages.length && !error ? (
        <p>Escreva sua primeira mensagem para iniciar o atendimento.</p>
      ) : null}
      {cursor ? (
        <button type="button" disabled={pending || sending} onClick={() => void load(cursor)}>
          Mais mensagens
        </button>
      ) : null}
      <p>
        Envie somente o necessário para explicar o problema. Não inclua senhas ou dados de
        moradores.
      </p>
      <label htmlFor={composerId}>Mensagem ao {reviewer ? "participante" : "suporte"}</label>
      <textarea
        id={composerId}
        value={text}
        maxLength={supportMessageLimit}
        disabled={sending || attempted.current !== null}
        onChange={(event) => setText(event.currentTarget.value)}
        rows={4}
      />
      <small>
        {text.length}/{supportMessageLimit}
      </small>
      <button
        type="button"
        disabled={sending || pending || !text.trim()}
        onClick={() => void send()}
      >
        {sending
          ? "Enviando..."
          : attempted.current
            ? "Tentar enviar novamente"
            : "Enviar mensagem"}
      </button>
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
    </div>
  );
}
