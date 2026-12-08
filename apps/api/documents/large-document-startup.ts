import type { Pool } from "pg";
import { isAbsolute } from "node:path";
import { createLargeDocumentUploadController } from "./large-document-upload.js";
import { createPostgresLargeOriginalPolicyRepository } from "./postgres-large-original-policy.js";

export function largeDocumentUploadConfiguration(environment: NodeJS.ProcessEnv) {
  const flag = environment.DOCUMENT_LARGE_PDF_ENABLED?.trim();
  if (flag === undefined || flag === "false") return undefined;
  if (flag !== "true") throw new Error("Opção de envio de PDFs grandes inválida.");
  const maximumResidentBytes = Number(environment.DOCUMENT_LARGE_PDF_MAX_RESIDENT_BYTES);
  const stagingRoot = environment.DOCUMENT_LARGE_PDF_STAGING_ROOT?.trim();
  if (
    environment.DEMO_MODE?.trim().toLowerCase() === "true" ||
    !environment.DATABASE_URL?.trim() ||
    !Number.isSafeInteger(maximumResidentBytes) ||
    maximumResidentBytes < 1024 * 1024 * 1024 ||
    !stagingRoot ||
    !isAbsolute(stagingRoot)
  )
    throw new Error("Configuração persistente de PDFs grandes incompleta.");
  return Object.freeze({ maximumResidentBytes, stagingRoot });
}

export async function createPublishedLargeDocumentUploads(
  pool: Pick<Pool, "connect">,
  configuration: NonNullable<ReturnType<typeof largeDocumentUploadConfiguration>>
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL ROLE app_runtime");
    const result = await client.query(
      "SELECT admission_mode FROM app.large_original_policy WHERE singleton"
    );
    if (
      result.rows.length !== 1 ||
      !["exact_original", "authorized_member"].includes(result.rows[0]?.admission_mode)
    )
      throw new Error("Política de PDFs grandes indisponível.");
    await client.query("COMMIT");
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    throw new Error("O banco ainda não está preparado para PDFs grandes.");
  } finally {
    client.release();
  }
  return createLargeDocumentUploadController({
    enabled: true,
    ...configuration,
    policy: createPostgresLargeOriginalPolicyRepository(pool)
  });
}
