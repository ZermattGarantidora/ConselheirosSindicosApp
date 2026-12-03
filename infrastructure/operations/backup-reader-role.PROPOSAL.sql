-- MATERIAL DE REVISÃO: todas as instruções abaixo são comentários; este arquivo não ativa nada.
-- Não é migration e não entra em scripts/db:migrate.
-- Antes de qualquer efeito: confirmar origem/destino, revisar preflight, permissões PUBLIC
-- e funções SECURITY DEFINER, diff/CI e autorização explícita do responsável.
-- BYPASSRLS permite ler TODAS as linhas das tabelas concedidas; jamais conceder à API/worker.
-- Não usar pg_read_all_data, pois alarga o acesso para schemas/extensões fora de app.
-- Não copiar este rascunho diretamente para produção ou criar LOGIN/senha nesta rodada.
/*
CREATE ROLE alvitra_backup_reader
  NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
GRANT USAGE ON SCHEMA app TO alvitra_backup_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA app TO alvitra_backup_reader;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA app TO alvitra_backup_reader;
ALTER ROLE alvitra_backup_reader SET default_transaction_read_only = on;
ALTER ROLE alvitra_backup_reader SET statement_timeout = '10min';
ALTER ROLE alvitra_backup_reader SET idle_in_transaction_session_timeout = '11min';
*/
-- default_transaction_read_only é defesa adicional, não substitui privilégios mínimos.
-- O papel não recebe membership de runtime/worker, pg_read_all_data, cron, net ou vault.
-- Privilégios herdados de PUBLIC devem ser auditados; REVOKE do papel não vence grant de PUBLIC.
-- Tabelas futuras exigem nova revisão/concessão, sem ALTER DEFAULT PRIVILEGES implícito.
-- Falha ao ler tabela nova bloqueia backup e aciona o procedimento de frescor; não omitir tabela.
-- LOGIN, segredo/passfile, custódia e teste de negação de escrita só serão preparados em
-- operação privada depois dos gates. Nenhuma senha fica no Git, argv, dump ou recibo.
