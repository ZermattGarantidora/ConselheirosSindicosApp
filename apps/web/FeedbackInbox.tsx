import { accountAwareFetch as fetch } from "./account-aware-fetch.js";
import { useEffect, useState } from "react";
import type { SavedMessageFeedback } from "../shared/message-feedback.js";

export function FeedbackInbox({
  headers,
  onClose
}: Readonly<{ headers: Readonly<Record<string, string>>; onClose(): void }>) {
  const [reports, setReports] = useState<readonly SavedMessageFeedback[]>([]);
  const [summary, setSummary] = useState<Record<SavedMessageFeedback["classification"], number>>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void load(undefined, controller.signal);
    return () => controller.abort();
  }, [revision]);
  async function load(before?: string, signal?: AbortSignal) {
    setPending(true);
    setError("");
    try {
      const response = await fetch(
        `/v1/chat/feedback-inbox${before ? `?before=${encodeURIComponent(before)}` : ""}`,
        { headers, credentials: "same-origin", cache: "no-store", ...(signal ? { signal } : {}) }
      );
      if (!response.ok) throw new Error();
      const body = (await response.json()) as {
        summary: Record<SavedMessageFeedback["classification"], number>;
        reports: readonly SavedMessageFeedback[];
        nextCursor: string | null;
      };
      if (!signal?.aborted) {
        setReports((old) =>
          before
            ? [
                ...new Map(
                  [...old, ...body.reports].map((report) => [report.feedbackId, report])
                ).values()
              ]
            : body.reports
        );
        setSummary(body.summary);
        setCursor(body.nextCursor);
      }
    } catch {
      if (!signal?.aborted) setError("Não foi possível recuperar os relatos privados.");
    } finally {
      if (!signal?.aborted) setPending(false);
    }
  }
  return (
    <section className="feedback-inbox" aria-label="Relatos para revisão humana">
      <h2>Relatos recebidos</h2>
      <p>Comentários enviados para triagem humana. Nenhuma correção é aplicada automaticamente.</p>
      {summary && !error && (
        <p>
          Corretas: {summary.correct} · Incompletas: {summary.incomplete} · Incorretas:{" "}
          {summary.incorrect}
        </p>
      )}
      <div className="feedback-actions">
        <button type="button" onClick={onClose}>
          Voltar à conversa
        </button>
        <button type="button" disabled={pending} onClick={() => setRevision((value) => value + 1)}>
          Atualizar relatos
        </button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {pending ? <p role="status">Carregando relatos...</p> : null}
      {!pending && !error && !reports.length ? <p>Nenhum relato recebido.</p> : null}
      {reports.map((report) => (
        <article key={report.feedbackId} aria-label="Relato recebido">
          <strong>{report.classification === "incomplete" ? "Incompleto" : "Incorreto"}</strong>
          <time dateTime={report.createdAt}>
            {new Date(report.createdAt).toLocaleString("pt-BR")}
          </time>
          <p>{report.comment}</p>
          <details>
            <summary>Referência do relato</summary>
            <p>Recibo: {report.feedbackId}</p>
            <p>Entrada: {report.entryId}</p>
            <p>Mensagem: {report.messageId}</p>
          </details>
        </article>
      ))}
      {cursor ? (
        <button type="button" disabled={pending} onClick={() => void load(cursor)}>
          Carregar mais relatos
        </button>
      ) : null}
    </section>
  );
}
