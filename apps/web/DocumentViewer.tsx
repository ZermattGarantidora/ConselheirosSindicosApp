import { accountAwareFetch as fetch } from "./account-aware-fetch.js";
import { useEffect, useRef, useState } from "react";

const wordMediaType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type DocumentToView = Readonly<{
  condominiumId: string;
  documentVersionId: string;
  title: string;
  page?: number;
  legalSourceId?: string;
}>;

export async function loadDocumentOriginal(
  fetchRequest: typeof fetch,
  document: DocumentToView,
  headers: Readonly<Record<string, string>>,
  signal: AbortSignal
): Promise<Blob> {
  const response = await fetchRequest(
    document.legalSourceId === undefined
      ? `/v1/condominiums/${encodeURIComponent(document.condominiumId)}/documents/${encodeURIComponent(document.documentVersionId)}/file`
      : `/v1/condominiums/${encodeURIComponent(document.condominiumId)}/legal-sources/${encodeURIComponent(document.legalSourceId)}/versions/${encodeURIComponent(document.documentVersionId)}/copy`,
    { credentials: "same-origin", cache: "no-store", headers, signal }
  );
  if (!response.ok)
    throw new Error(
      document.legalSourceId === undefined
        ? "Não foi possível abrir o original. Confira seu acesso e tente novamente."
        : "Não foi possível abrir a cópia de consulta. Confira seu acesso e tente novamente."
    );
  const blob = await response.blob();
  const allowedTypes =
    document.legalSourceId === undefined
      ? [
          "application/pdf",
          "image/jpeg",
          "image/png",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ]
      : ["application/pdf"];
  if (!allowedTypes.includes(blob.type)) {
    throw new Error("O formato do arquivo não permite visualização segura.");
  }
  return blob;
}

export function DocumentViewer({
  document,
  headers,
  onClose
}: Readonly<{
  document: DocumentToView;
  headers: Readonly<Record<string, string>>;
  onClose: () => void;
}>) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [original, setOriginal] = useState<Readonly<{ url: string; mediaType: string }>>();
  const [wordPdf, setWordPdf] = useState<string>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const headersKey = JSON.stringify(headers);

  useEffect(() => {
    const previousFocus = window.document.activeElement;
    dialog.current?.showModal();
    return () => {
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const objectUrls: string[] = [];
    setOriginal(undefined);
    setWordPdf(undefined);
    setError("");
    void loadDocumentOriginal(
      fetch,
      document,
      JSON.parse(headersKey) as Record<string, string>,
      controller.signal
    )
      .then(async (blob) => {
        if (controller.signal.aborted) return;
        const objectUrl = URL.createObjectURL(blob);
        objectUrls.push(objectUrl);
        setOriginal({ url: objectUrl, mediaType: blob.type });
        if (blob.type === wordMediaType) {
          const preview = await loadWordPdfPreview(
            fetch,
            document,
            JSON.parse(headersKey) as Record<string, string>,
            AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)])
          );
          if (controller.signal.aborted) return;
          const url = URL.createObjectURL(preview);
          objectUrls.push(url);
          setWordPdf(url);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            failure instanceof Error ? failure.message : "Não foi possível abrir o original."
          );
        }
      });
    return () => {
      controller.abort();
      for (const url of objectUrls) URL.revokeObjectURL(url);
    };
  }, [document, headersKey, attempt]);

  return (
    <dialog
      ref={dialog}
      className="document-viewer"
      aria-label={`${document.legalSourceId === undefined ? "Documento completo" : "Cópia de consulta"}: ${document.title}`}
      onCancel={onClose}
    >
      <header>
        <strong>{document.title}</strong>
        {original === undefined ? null : (
          <a href={original.url} download={document.title}>
            {document.legalSourceId === undefined ? "Baixar original" : "Baixar cópia de consulta"}
          </a>
        )}
        {wordPdf ? (
          <a href={wordPdf} download={document.title.replace(/\.docx$/iu, "") + ".pdf"}>
            Baixar PDF
          </a>
        ) : null}
        <button type="button" onClick={onClose}>
          Fechar
        </button>
      </header>
      {error !== "" ? (
        <div role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => setAttempt((value) => value + 1)}>
            Tentar novamente
          </button>
        </div>
      ) : original === undefined ? (
        <p role="status">
          {document.legalSourceId === undefined
            ? "Abrindo documento completo..."
            : "Abrindo cópia de consulta..."}
        </p>
      ) : original.mediaType === wordMediaType ? (
        wordPdf ? (
          <>
            <p className="document-preview-note">
              Prévia em PDF. A paginação pode variar em relação ao Word.
              {document.page ? ` Referência citada: bloco ${document.page} do texto lido.` : ""}
            </p>
            <iframe title={`PDF do Word: ${document.title}`} src={`${wordPdf}#page=1&view=FitH`} />
          </>
        ) : (
          <p role="status">Preparando PDF para visualização...</p>
        )
      ) : original.mediaType === "application/pdf" ? (
        <iframe
          title={`${document.legalSourceId === undefined ? "PDF completo" : "Cópia de consulta"}: ${document.title}`}
          src={`${original.url}#page=${document.page ?? 1}&view=FitH`}
        />
      ) : (
        <div className="document-viewer-image">
          <img src={original.url} alt={document.title} />
        </div>
      )}
    </dialog>
  );
}

export async function loadWordPdfPreview(
  fetchRequest: typeof fetch,
  document: DocumentToView,
  headers: Readonly<Record<string, string>>,
  signal: AbortSignal
): Promise<Blob> {
  let response: Response;
  try {
    response = await fetchRequest(
      `/v1/condominiums/${encodeURIComponent(document.condominiumId)}/documents/${encodeURIComponent(document.documentVersionId)}/preview`,
      { credentials: "same-origin", cache: "no-store", headers, signal }
    );
  } catch {
    throw new Error(
      "Não foi possível carregar a prévia em PDF. Tente novamente ou baixe o Word original."
    );
  }
  if (!response.ok)
    throw new Error(
      response.status === 429
        ? "Outra prévia está sendo preparada. Aguarde alguns instantes e tente novamente."
        : "Não foi possível preparar a prévia em PDF. Tente novamente ou baixe o Word original."
    );
  let blob: Blob;
  try {
    blob = await response.blob();
  } catch {
    throw new Error(
      "Não foi possível carregar a prévia em PDF. Tente novamente ou baixe o Word original."
    );
  }
  if (blob.type !== "application/pdf" || !blob.size)
    throw new Error("A prévia em PDF não está disponível. Você pode baixar o Word original.");
  return blob;
}
