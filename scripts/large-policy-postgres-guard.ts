/** Apenas o serviço efêmero e marcado do workflow; nenhuma URL remota é aceita. */
export function largePolicyPostgresTestConfiguration(
  args: readonly string[],
  environment: NodeJS.ProcessEnv
) {
  const expected = {
    CI: "true",
    GITHUB_ACTIONS: "true",
    LARGE_ORIGINALS_SQL_CONFIRMATION: "synthetic-ci-only",
    PGHOST: "127.0.0.1",
    PGPORT: "5432",
    PGUSER: "postgres",
    PGPASSWORD: "synthetic-local-only",
    PGDATABASE: "alvitra_large_synthetic_ci"
  };
  if (
    args.length !== 1 ||
    args[0] !== "--confirm-synthetic-ci" ||
    Object.entries(expected).some(([key, value]) => environment[key] !== value) ||
    [
      "DATABASE_URL",
      "DATABASE_ADMIN_URL",
      "NEON_INTEGRATION_DATABASE_URL",
      "SUPABASE_INTEGRATION_DATABASE_URL"
    ].some((key) => environment[key] !== undefined)
  )
    throw new Error("Ensaio do leitor exige o serviço CI sintético confirmado.");
  return {
    host: "127.0.0.1",
    port: 5432,
    user: "postgres",
    password: "synthetic-local-only",
    database: "alvitra_large_synthetic_ci",
    max: 2,
    options: "-c alvitra.synthetic_confirmation=synthetic-ci-only"
  };
}
