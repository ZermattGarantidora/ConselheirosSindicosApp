BEGIN;
DO $$
BEGIN
 IF current_setting('cluster_name') <> 'p1_activation_chain_disposable' OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
 OR current_database()<>'p1_activation_chain' OR current_user<>'fixture_migrator' OR session_user<>current_user
 OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='app_invite_authority' AND NOT
   (rolsuper OR rolcanlogin OR rolinherit OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR EXISTS (SELECT FROM pg_auth_members WHERE member='app_invite_authority'::regrole
   OR (roleid='app_invite_authority'::regrole AND member<>current_user::regrole))
 THEN RAISE EXCEPTION 'Ambiente ou papéis incompatíveis'; END IF;
END $$;
-- Six slots, populated exclusively by deployment governance from the approved roster.
CREATE TABLE app.invitation_administrators(slot smallint PRIMARY KEY CHECK(slot BETWEEN 1 AND 6),
 user_id uuid UNIQUE NOT NULL REFERENCES app.users(id));
CREATE TABLE app.invitation_events(invite_id uuid NOT NULL REFERENCES app.future_activation_invites(id),
 action text NOT NULL CHECK(action IN ('issued','revoked','redeemed','destination_removed')), actor uuid REFERENCES app.users(id),
 CHECK((action='destination_removed')=(actor IS NULL)),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(invite_id,action));
ALTER TABLE app.invitation_administrators ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.invitation_administrators FORCE ROW LEVEL SECURITY;
ALTER TABLE app.invitation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.invitation_events FORCE ROW LEVEL SECURITY;
GRANT USAGE, CREATE ON SCHEMA app TO app_invite_authority;
GRANT CREATE ON SCHEMA app TO app_activation_consumer;
REVOKE INSERT(id,invited_email,target_condominium_id,verifier,expires_at,remaining_attempts)
 ON app.future_activation_invites FROM app_invite_operator;
DROP POLICY issue_named_invite ON app.future_activation_invites;
GRANT SELECT ON app.invitation_administrators TO app_invite_authority;
CREATE POLICY admin_roster ON app.invitation_administrators FOR SELECT TO app_invite_authority USING(true);
GRANT SELECT(token_hash,user_id,holder_mfa_verified_at,expires_at,revoked_at) ON app.auth_sessions TO app_invite_authority,app_activation_consumer;
CREATE POLICY invite_live_sessions ON app.auth_sessions FOR SELECT TO app_invite_authority,app_activation_consumer
 USING(revoked_at IS NULL AND expires_at>statement_timestamp() AND holder_mfa_verified_at>statement_timestamp()-interval '10 minutes');
GRANT SELECT(id,status,email_verified_at,mfa_enabled_at) ON app.users TO app_invite_authority;
GRANT SELECT(mfa_enabled_at) ON app.users TO app_activation_consumer;
CREATE POLICY admin_active_account ON app.users FOR SELECT TO app_invite_authority USING
 (status='active' AND email_verified_at IS NOT NULL AND id IN(SELECT user_id FROM app.invitation_administrators));
-- Colunas referenciadas pela política preexistente de leitura de condomínios.
GRANT SELECT(condominium_id,user_id,status,valid_from,valid_until) ON app.memberships TO app_invite_authority;
GRANT SELECT(id,status) ON app.condominiums TO app_invite_authority,app_activation_consumer;
CREATE POLICY invite_live_target ON app.condominiums FOR SELECT TO app_invite_authority,app_activation_consumer USING(status='active');
GRANT INSERT(id,authorized_by,invited_email,target_condominium_id,verifier,expires_at,remaining_attempts),
 SELECT(id,authorized_by,consumed_at,remaining_attempts),UPDATE(remaining_attempts) ON app.future_activation_invites TO app_invite_authority;
CREATE POLICY admin_issue ON app.future_activation_invites FOR INSERT TO app_invite_authority WITH CHECK
 (authorized_by IS NOT NULL AND invited_email IS NOT NULL AND user_id IS NULL AND consumed_at IS NULL);
CREATE POLICY admin_read_invite ON app.future_activation_invites FOR SELECT TO app_invite_authority USING(authorized_by IS NOT NULL);
CREATE POLICY admin_cancel ON app.future_activation_invites FOR UPDATE TO app_invite_authority USING(consumed_at IS NULL) WITH CHECK(remaining_attempts=0);
GRANT INSERT(invite_id,action,actor) ON app.invitation_events TO app_invite_authority,app_activation_consumer;
CREATE POLICY audit_intent ON app.invitation_events FOR INSERT TO app_invite_authority WITH CHECK(action IN ('issued','revoked'));
CREATE POLICY audit_redemption ON app.invitation_events FOR INSERT TO app_activation_consumer WITH CHECK(action IN ('redeemed','destination_removed'));
GRANT INSERT(id,condominium_id,user_id,role_key,status,valid_from,revision) ON app.memberships TO app_activation_consumer;
CREATE POLICY invite_manager_grant ON app.memberships FOR INSERT TO app_activation_consumer WITH CHECK
 (role_key='manager' AND status='active' AND EXISTS(SELECT FROM app.future_activation_invites i
 WHERE i.id=memberships.id AND i.target_condominium_id=memberships.condominium_id AND i.user_id=memberships.user_id
 AND i.authorized_by IS NOT NULL AND i.consumed_at IS NOT NULL));
-- FOR SHARE precisa de UPDATE de ao menos uma coluna. Nas tabelas com FORCE
-- RLS, a política autoriza o bloqueio e rejeita a gravação do novo valor.
GRANT UPDATE(id) ON app.users,app.condominiums TO app_invite_authority,app_activation_consumer;
CREATE POLICY invite_lock_account ON app.users FOR UPDATE TO app_invite_authority,app_activation_consumer
 USING(true) WITH CHECK(false);
CREATE POLICY invite_lock_target ON app.condominiums FOR UPDATE TO app_invite_authority,app_activation_consumer
 USING(true) WITH CHECK(false);
GRANT UPDATE(slot) ON app.invitation_administrators TO app_invite_authority;
CREATE POLICY invite_lock_roster ON app.invitation_administrators FOR UPDATE TO app_invite_authority
 USING(true) WITH CHECK(false);
-- auth_sessions conserva as permissões e o comportamento das rotas anteriores.
-- Um trigger só para os dois donos técnicos veda até UPDATE de last_seen_at;
-- os donos só precisam de manter o comprovante de MFA estável com FOR SHARE.
GRANT UPDATE(last_seen_at) ON app.auth_sessions TO app_invite_authority,app_activation_consumer;
CREATE FUNCTION app.reject_invite_owner_session_write() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 RAISE EXCEPTION 'Somente bloqueio de leitura da sessão' USING ERRCODE='42501';
END $$;
REVOKE ALL ON FUNCTION app.reject_invite_owner_session_write() FROM PUBLIC;
CREATE TRIGGER invite_session_read_lock_only BEFORE UPDATE OF last_seen_at ON app.auth_sessions
 FOR EACH ROW WHEN (current_user IN ('app_invite_authority','app_activation_consumer'))
 EXECUTE FUNCTION app.reject_invite_owner_session_write();
-- A reserva captura a geração confirmada na emissão. A revogação avança a
-- geração do par titular/condomínio na mesma transação que encerra o vínculo.
CREATE TABLE app.invitation_revocation_clock (
 singleton boolean PRIMARY KEY CHECK(singleton), generation bigint NOT NULL CHECK(generation>=0));
INSERT INTO app.invitation_revocation_clock VALUES(true,0);
ALTER TABLE app.invitation_revocation_clock ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.invitation_revocation_clock FORCE ROW LEVEL SECURITY;
GRANT SELECT(generation) ON app.invitation_revocation_clock TO app_invite_authority,app_activation_consumer;
GRANT UPDATE(generation) ON app.invitation_revocation_clock TO app_activation_consumer;
CREATE POLICY read_invitation_clock ON app.invitation_revocation_clock FOR SELECT
 TO app_invite_authority,app_activation_consumer USING(true);
CREATE POLICY advance_invitation_clock ON app.invitation_revocation_clock FOR UPDATE
 TO app_activation_consumer USING(true) WITH CHECK(generation>0);
GRANT SELECT, INSERT(user_id,condominium_id,generation),UPDATE(generation)
 ON app.invitation_revocation_fences TO app_activation_consumer;
CREATE POLICY read_invitation_fence ON app.invitation_revocation_fences FOR SELECT TO app_activation_consumer USING(true);
CREATE POLICY add_invitation_fence ON app.invitation_revocation_fences FOR INSERT TO app_activation_consumer WITH CHECK(true);
CREATE POLICY update_invitation_fence ON app.invitation_revocation_fences FOR UPDATE TO app_activation_consumer USING(true) WITH CHECK(true);
GRANT INSERT(issuance_generation) ON app.future_activation_invites TO app_invite_authority;
GRANT SELECT(issuance_generation) ON app.future_activation_invites TO app_activation_consumer;
CREATE FUNCTION app.fence_departed_manager() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=on AS $$
DECLARE next_generation bigint;
BEGIN
 UPDATE app.invitation_revocation_clock SET generation=generation+1 RETURNING generation INTO STRICT next_generation;
 INSERT INTO app.invitation_revocation_fences(user_id,condominium_id,generation)
 VALUES(OLD.user_id,OLD.condominium_id,next_generation)
 ON CONFLICT(user_id,condominium_id) DO UPDATE SET generation=EXCLUDED.generation;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.fence_departed_manager() FROM PUBLIC;
CREATE TRIGGER fence_departed_manager AFTER UPDATE OF status,role_key,user_id,condominium_id,valid_from,valid_until ON app.memberships
 FOR EACH ROW WHEN (OLD.role_key='manager' AND OLD.status='active'
 AND (NEW.status<>'active' OR NEW.role_key<>'manager'
      OR NEW.user_id<>OLD.user_id OR NEW.condominium_id<>OLD.condominium_id
      OR ((NEW.valid_from IS DISTINCT FROM OLD.valid_from OR NEW.valid_until IS DISTINCT FROM OLD.valid_until)
       AND (OLD.valid_until<=statement_timestamp() OR NEW.valid_until<=statement_timestamp()
            OR OLD.valid_from>statement_timestamp() OR NEW.valid_from>statement_timestamp()))))
 EXECUTE FUNCTION app.fence_departed_manager();
CREATE TRIGGER fence_removed_manager AFTER DELETE ON app.memberships
 FOR EACH ROW WHEN (OLD.role_key='manager') EXECUTE FUNCTION app.fence_departed_manager();
ALTER FUNCTION app.fence_departed_manager() OWNER TO app_activation_consumer;
-- Encerra pendências sem apagar as intenções históricas do destino.
CREATE FUNCTION app.close_removed_destination_invites() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=on AS $$
BEGIN
 WITH closed AS (
   UPDATE app.future_activation_invites SET remaining_attempts=0
   WHERE target_condominium_id=OLD.id AND consumed_at IS NULL AND remaining_attempts>0
   RETURNING id
 )
 INSERT INTO app.invitation_events(invite_id,action,actor)
 SELECT id,'destination_removed',NULL FROM closed;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.close_removed_destination_invites() FROM PUBLIC;
CREATE TRIGGER close_removed_destination_invites AFTER DELETE ON app.condominiums
 FOR EACH ROW EXECUTE FUNCTION app.close_removed_destination_invites();
ALTER FUNCTION app.close_removed_destination_invites() OWNER TO app_activation_consumer;
CREATE FUNCTION app.admin_invite_action(p_session text,p_id uuid,p_email text,p_target uuid,p_verifier bytea,p_cancel boolean,p_team uuid[])
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=on AS $$
DECLARE actor_id uuid; proof_deadline timestamptz;
BEGIN
 IF cardinality(p_team) IS DISTINCT FROM 6 OR
   (SELECT count(*) FROM (SELECT slot FROM app.invitation_administrators WHERE user_id=ANY(p_team) ORDER BY slot FOR SHARE) AS locked_roster) <> 6
 THEN RETURN false; END IF;
 SELECT u.id,least(s.expires_at,s.holder_mfa_verified_at+interval '10 minutes') INTO actor_id,proof_deadline FROM app.auth_sessions s JOIN app.users u ON u.id=s.user_id JOIN app.invitation_administrators a ON a.user_id=u.id
 WHERE s.token_hash=p_session AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
 AND s.holder_mfa_verified_at>clock_timestamp()-interval '10 minutes' AND u.mfa_enabled_at<=s.holder_mfa_verified_at
 AND u.email_verified_at IS NOT NULL AND u.status='active' FOR SHARE OF u,s;
 IF actor_id IS NULL OR proof_deadline<=clock_timestamp() THEN RETURN false; END IF;
 IF p_cancel IS NULL THEN RETURN true; END IF;
 IF p_cancel THEN
   PERFORM 1 FROM app.future_activation_invites WHERE id=p_id AND authorized_by IS NOT NULL AND remaining_attempts>0 AND consumed_at IS NULL FOR UPDATE;
   IF NOT FOUND OR proof_deadline<=clock_timestamp() THEN RETURN false; END IF;
   UPDATE app.future_activation_invites SET remaining_attempts=0 WHERE id=p_id AND authorized_by IS NOT NULL AND remaining_attempts>0 AND consumed_at IS NULL;
   IF NOT FOUND THEN RETURN false; END IF;
 ELSE
   PERFORM 1 FROM app.condominiums WHERE id=p_target AND status='active' FOR SHARE;
   IF NOT FOUND OR proof_deadline<=clock_timestamp() OR p_email IS NULL OR octet_length(p_verifier) IS DISTINCT FROM 32 THEN RETURN false; END IF;
   INSERT INTO app.future_activation_invites(id,authorized_by,invited_email,target_condominium_id,verifier,expires_at,remaining_attempts,issuance_generation)
   VALUES(p_id,actor_id,lower(btrim(p_email)),p_target,p_verifier,clock_timestamp()+interval '24 hours',5,
     (SELECT generation FROM app.invitation_revocation_clock));
 END IF;
 INSERT INTO app.invitation_events(invite_id,action,actor) VALUES(p_id,CASE WHEN p_cancel THEN 'revoked' ELSE 'issued' END,actor_id);
 RETURN true;
END $$;
CREATE FUNCTION app.redeem_admin_invite(p_id uuid,p_user uuid,p_digest bytea,p_session text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=on AS $$
DECLARE i record; t timestamptz; proof_deadline timestamptz; locked_target uuid;
BEGIN
 -- Ordena destino antes da reserva, assim como a exclusão legítima do destino.
 SELECT target_condominium_id INTO locked_target FROM app.future_activation_invites WHERE id=p_id;
 IF NOT FOUND THEN RETURN false; END IF;
 IF locked_target IS NOT NULL THEN
   PERFORM 1 FROM app.condominiums WHERE id=locked_target AND status='active' FOR SHARE;
   IF NOT FOUND THEN RETURN false; END IF;
 END IF;
 SELECT id,authorized_by,invited_email,target_condominium_id,consumed_at,expires_at,remaining_attempts,verifier,issuance_generation INTO i FROM app.future_activation_invites WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR i.target_condominium_id IS DISTINCT FROM locked_target THEN RETURN false; END IF;
 IF i.authorized_by IS NULL THEN RETURN app.consume_future_activation(p_id,p_user,p_digest); END IF;
 t:=clock_timestamp();
 IF i.consumed_at IS NOT NULL OR i.expires_at<=t OR i.remaining_attempts=0 THEN RETURN false; END IF;
 SELECT least(s.expires_at,s.holder_mfa_verified_at+interval '10 minutes') INTO proof_deadline FROM app.users u JOIN app.auth_sessions s ON s.user_id=u.id WHERE u.id=p_user AND lower(u.email)=i.invited_email
 AND u.status='active' AND u.email_verified_at IS NOT NULL AND s.token_hash=p_session AND s.revoked_at IS NULL
 AND s.expires_at>t AND s.holder_mfa_verified_at>t-interval '10 minutes' AND u.mfa_enabled_at<=s.holder_mfa_verified_at FOR SHARE OF u,s;
 IF NOT FOUND THEN RETURN false; END IF;
 IF least(i.expires_at,proof_deadline)<=clock_timestamp() THEN RETURN false; END IF;
 IF p_digest IS DISTINCT FROM i.verifier THEN
   UPDATE app.future_activation_invites SET remaining_attempts=remaining_attempts-1 WHERE id=p_id; RETURN false;
 END IF;
 -- A linha de escopo arbitra a ordem com uma saída de síndico concorrente.
 INSERT INTO app.invitation_revocation_fences(user_id,condominium_id,generation)
 VALUES(p_user,i.target_condominium_id,0) ON CONFLICT DO NOTHING;
 PERFORM 1 FROM app.invitation_revocation_fences
 WHERE user_id=p_user AND condominium_id=i.target_condominium_id AND generation<=i.issuance_generation FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 t:=clock_timestamp();
 IF least(i.expires_at,proof_deadline)<=t THEN RETURN false; END IF;
 UPDATE app.future_activation_invites SET remaining_attempts=remaining_attempts-1,user_id=p_user,consumed_at=t WHERE id=p_id;
 IF NOT EXISTS (SELECT FROM app.memberships WHERE user_id=p_user AND condominium_id=i.target_condominium_id AND role_key='manager'
 AND status='active' AND valid_from<=t AND (valid_until IS NULL OR valid_until>t)) THEN
   INSERT INTO app.memberships(id,condominium_id,user_id,role_key,status,valid_from,revision)
   VALUES(p_id,i.target_condominium_id,p_user,'manager','active',t,'individual-invite');
 END IF;
 INSERT INTO app.invitation_events(invite_id,action,actor) VALUES(p_id,'redeemed',p_user);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION app.admin_invite_action(text,uuid,text,uuid,bytea,boolean,uuid[]),app.redeem_admin_invite(uuid,uuid,bytea,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.admin_invite_action(text,uuid,text,uuid,bytea,boolean,uuid[]) TO app_invite_operator;
GRANT EXECUTE ON FUNCTION app.redeem_admin_invite(uuid,uuid,bytea,text) TO app_activation_exchange;
ALTER FUNCTION app.admin_invite_action(text,uuid,text,uuid,bytea,boolean,uuid[]) OWNER TO app_invite_authority;
ALTER FUNCTION app.redeem_admin_invite(uuid,uuid,bytea,text) OWNER TO app_activation_consumer;
REVOKE CREATE ON SCHEMA app FROM app_invite_authority,app_activation_consumer;
COMMIT;
