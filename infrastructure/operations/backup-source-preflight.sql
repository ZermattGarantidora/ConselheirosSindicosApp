-- Somente leitura. Preparação para revisão privada, não executada nesta rodada.
-- Não lê linhas de clientes, senhas, tokens ou definições de credenciais.
-- Não é prova de ausência de escrita/egress: a revisão de privilégios externos e os testes
-- negativos no destino isolado continuam gates antes de criar LOGIN ou ativar o backup.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10s';
SELECT current_database() AS database_name, current_user AS operator,
       current_setting('server_version_num') AS server_version_num,
       pg_is_in_recovery() AS replica;
SELECT pg_get_userbyid(c.relowner) AS owner_name, c.relkind, count(*) AS objects,
       sum(pg_total_relation_size(c.oid)) AS approximate_bytes
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='app' AND c.relkind IN ('r','p','m')
GROUP BY c.relowner,c.relkind ORDER BY owner_name,c.relkind;
SELECT r.rolname, r.rolcanlogin, r.rolsuper, r.rolcreatedb, r.rolcreaterole,
       r.rolreplication, r.rolbypassrls, r.rolinherit
FROM pg_roles r WHERE r.rolname IN
 ('alvitra_backup_reader','app_runtime','app_worker','app_ai_executor')
ORDER BY r.rolname;
SELECT c.relname AS table_name, c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='app' AND c.relkind IN ('r','p') ORDER BY table_name;
SELECT n.nspname, p.oid::regprocedure::text AS function_identity,
       p.prosecdef AS security_definer,
       EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
               WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='app' AND p.prosecdef
ORDER BY function_identity;
-- Fora de app, somente ACLs de schemas e contagens de funções alcançáveis de PUBLIC.
-- Sem prosrc, corpos SQL, valores de extensões/Vault ou leitura de tabelas desses schemas.
WITH schema_access AS (
 SELECT n.oid,n.nspname,
   EXISTS(SELECT 1 FROM aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a
          WHERE a.grantee=0 AND a.privilege_type='USAGE') AS public_usage,
   CASE WHEN to_regrole('alvitra_backup_reader') IS NULL THEN NULL
        ELSE has_schema_privilege(to_regrole('alvitra_backup_reader'),n.oid,'USAGE') END AS backup_role_usage
 FROM pg_namespace n
 WHERE n.nspname NOT LIKE 'pg_temp_%' AND n.nspname NOT LIKE 'pg_toast%'
   AND n.nspname<>'information_schema'
)
SELECT s.nspname,s.public_usage,s.backup_role_usage,
 count(p.oid) AS public_volatile_or_definer_functions
FROM schema_access s LEFT JOIN pg_proc p ON p.pronamespace=s.oid
 AND (p.prosecdef OR p.provolatile='v')
 AND (s.public_usage OR s.backup_role_usage IS TRUE OR s.nspname='app')
 AND EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
             WHERE a.grantee=0 AND a.privilege_type='EXECUTE')
GROUP BY s.nspname,s.public_usage,s.backup_role_usage ORDER BY s.nspname;
SELECT member.rolname AS member_name, granted.rolname AS granted_role, m.admin_option
FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member
JOIN pg_roles granted ON granted.oid=m.roleid
WHERE member.rolname='alvitra_backup_reader' OR granted.rolname='alvitra_backup_reader'
ORDER BY member_name,granted_role;
WITH RECURSIVE inherited(oid) AS (
 SELECT to_regrole('alvitra_backup_reader')::oid WHERE to_regrole('alvitra_backup_reader') IS NOT NULL
 UNION SELECT m.roleid FROM pg_auth_members m JOIN inherited i ON m.member=i.oid
)
SELECT r.rolname,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication
FROM inherited i JOIN pg_roles r ON r.oid=i.oid ORDER BY r.rolname;
COMMIT;
