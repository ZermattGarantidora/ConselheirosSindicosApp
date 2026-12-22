import { accountAwareFetch as fetch } from "./account-aware-fetch.js";
import { useEffect, useId, useRef, useState } from "react";
import {
  maximumReportLength,
  type FeedbackTarget,
  type MessageRating,
  type SavedMessageFeedback
} from "../shared/message-feedback.js";

export function feedbackUrl(target: FeedbackTarget): string {
  return target.answerId && target.scope.kind === "chat"
    ? `/v1/condominiums/${encodeURIComponent(target.scope.condominiumId)}/answers/${encodeURIComponent(target.answerId)}/feedback`
    : `/v1/chat/messages/${encodeURIComponent(target.messageId)}/feedback`;
}
export function MessageFeedback({
  target,
  headers,
  request = fetch
}: Readonly<{
  target?: FeedbackTarget | undefined;
  headers: Readonly<Record<string, string>>;
  request?: typeof fetch;
}>) {
  const [saved, setSaved] = useState<SavedMessageFeedback>();
  const [editing, setEditing] = useState<Exclude<MessageRating, "correct">>();
  const [comment, setComment] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [revision, setRevision] = useState(0);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const reportForm = useRef<HTMLFormElement>(null);
  const fieldId = useId();
  const attempt = useRef<{ payload: string; id: string } | undefined>(undefined);
  const saving = useRef<AbortController | undefined>(undefined);
  const reading = useRef<AbortController | undefined>(undefined);
  const targetKey = JSON.stringify(target),
    headersKey = JSON.stringify(headers);
  useEffect(() => {
    setSaved(undefined);
    setEditing(undefined);
    setComment("");
    setError("");
    setConfirmation("");
    if (!target) return;
    const controller = new AbortController();
    reading.current = controller;
    const query = new URLSearchParams({
      entryId: target.entryId,
      scope: JSON.stringify(target.scope)
    });
    void request(`/v1/chat/messages/${encodeURIComponent(target.messageId)}/feedback?${query}`, {
      credentials: "same-origin",
      cache: "no-store",
      headers,
      signal: controller.signal
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const result = (await response.json()) as { feedback: SavedMessageFeedback | null };
        if (!controller.signal.aborted) setSaved(result.feedback ?? undefined);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Não foi possível recuperar a avaliação anterior.");
      });
    return () => {
      controller.abort();
      saving.current?.abort();
    };
  }, [targetKey, headersKey, revision, request]);
  useEffect(() => {
    if (editing) {
      textarea.current?.focus();
      reportForm.current?.scrollIntoView({ block: "nearest" });
    }
  }, [editing]);

  async function submit(classification: MessageRating) {
    if (!target || saving.current) return;
    reading.current?.abort();
    const normalized = classification === "correct" ? null : comment.trim();
    if (classification !== "correct" && (!normalized || normalized.length > maximumReportLength))
      return;
    const payload = JSON.stringify({ ...target, classification, comment: normalized });
    if (attempt.current?.payload !== payload)
      attempt.current = { payload, id: crypto.randomUUID() };
    const controller = new AbortController();
    saving.current = controller;
    setPending(true);
    setError("");
    setConfirmation("");
    try {
      const response = await request(feedbackUrl(target), {
        method: "POST",
        credentials: "same-origin",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ ...JSON.parse(payload), requestId: attempt.current!.id }),
        signal: controller.signal
      });
      if (!response.ok) throw new Error();
      const result = (await response.json()) as SavedMessageFeedback & { durable: boolean };
      if (
        result.entryId !== target.entryId ||
        result.messageId !== target.messageId ||
        result.classification !== classification ||
        !result.feedbackId
      )
        throw new Error();
      if (!controller.signal.aborted) {
        setSaved(result);
        setEditing(undefined);
        setComment("");
        attempt.current = undefined;
        setConfirmation(
          `${classification === "correct" ? "Avaliação salva." : "Relato salvo para revisão humana."}${result.durable ? "" : " Ambiente de teste: o registro é temporário."}`
        );
      }
    } catch {
      if (!controller.signal.aborted)
        setError("Não foi possível confirmar o salvamento. Tente enviar novamente.");
    } finally {
      if (saving.current === controller) saving.current = undefined;
      if (!controller.signal.aborted) setPending(false);
    }
  }
  if (!target) return null;
  return (
    <section className="message-feedback" aria-label="Avaliar mensagem">
      <div className="feedback">
        {(["correct", "incomplete", "incorrect"] as const).map((classification) => (
          <button
            type="button"
            key={classification}
            disabled={!target || pending}
            aria-pressed={saved?.classification === classification}
            className={saved?.classification === classification ? "selected" : ""}
            onClick={() => {
              setError("");
              setConfirmation("");
              if (classification === "correct") {
                setEditing(undefined);
                void submit(classification);
              } else {
                setEditing(classification);
                setComment(saved?.classification === classification ? (saved.comment ?? "") : "");
              }
            }}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              {classification === "correct" ? (
                <path d="m5 10 3 3 7-7" />
              ) : classification === "incomplete" ? (
                <>
                  <circle cx="10" cy="10" r="6" />
                  <path d="M10 6v4l3 2" />
                </>
              ) : (
                <>
                  <path d="m6 6 8 8M14 6l-8 8" />
                </>
              )}
            </svg>
            {
              { correct: "Correto", incomplete: "Incompleto", incorrect: "Incorreto" }[
                classification
              ]
            }
          </button>
        ))}
      </div>
      {editing ? (
        <form
          className="feedback-report"
          ref={reportForm}
          aria-label="Relatar problema na mensagem"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(editing);
          }}
        >
          <label htmlFor={fieldId}>O que aconteceu?</label>
          <textarea
            id={fieldId}
            aria-describedby={`${fieldId}-help`}
            ref={textarea}
            value={comment}
            maxLength={maximumReportLength}
            rows={3}
            placeholder="Conte em poucas palavras o que faltou ou estava errado."
            disabled={pending}
            onChange={(event) => setComment(event.target.value)}
            required
          />
          <small id={`${fieldId}-help`}>
            {comment.length}/{maximumReportLength} caracteres. O relato será enviado à equipe para
            revisão humana. Evite dados pessoais desnecessários.
          </small>
          <div className="feedback-actions">
            <button
              type="submit"
              disabled={pending || !comment.trim() || comment.trim().length > maximumReportLength}
            >
              {pending ? "Salvando..." : "Enviar relato"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setEditing(undefined);
                setComment("");
                setError("");
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : null}
      {error ? (
        <div role="alert" className="feedback-error">
          <p>{error}</p>
          {!editing && !pending ? (
            <button type="button" onClick={() => setRevision((value) => value + 1)}>
              Tentar novamente
            </button>
          ) : null}
        </div>
      ) : null}
      {confirmation || saved ? (
        <p role="status">
          {confirmation ||
            `Avaliação salva: ${{ correct: "Correto", incomplete: "Incompleto", incorrect: "Incorreto" }[saved!.classification]}.`}
        </p>
      ) : null}
    </section>
  );
}
