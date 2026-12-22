BEGIN;
-- Candidata local: só admite cluster de ensaio identificado e estado inicial limpo.
DO $guard$
BEGIN
  IF current_setting('cluster_name') <> 'p1_activation_chain_disposable'
     OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
     OR current_database() <> 'p1_activation_chain'
     OR current_user <> 'fixture_migrator' OR session_user <> current_user
     OR EXISTS (SELECT FROM pg_roles WHERE rolname=current_user
                AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
  THEN RAISE EXCEPTION 'Destino ou migrador fora do contrato local'; END IF;
  IF to_regclass('app.future_activation_invites') IS NOT NULL OR EXISTS (
     SELECT FROM pg_proc WHERE pronamespace='app'::regnamespace AND proname IN
       ('consume_future_activation','reserve_invited_registration','finish_account_mfa_session','resolve_activated_holder'))
     OR EXISTS (SELECT FROM pg_attribute WHERE attrelid='app.auth_sessions'::regclass
       AND attname='holder_mfa_verified_at' AND NOT attisdropped)
  THEN RAISE EXCEPTION 'Estado parcial ou previamente aplicado: reconciliar catálogo'; END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('app_activation_consumer','app_activation_exchange','app_invite_operator')
      AND NOT (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)) <> 3
    OR EXISTS (SELECT FROM pg_auth_members WHERE member IN
      ('app_activation_consumer'::regrole,'app_activation_exchange'::regrole,'app_invite_operator'::regrole)
      OR (roleid IN ('app_activation_consumer'::regrole,'app_activation_exchange'::regrole,'app_invite_operator'::regrole)
        AND member <> current_user::regrole))
    OR EXISTS (SELECT FROM pg_auth_members WHERE roleid='app_invite_operator'::regrole)
  THEN RAISE EXCEPTION 'Provisionamento técnico incompatível'; END IF;
END
$guard$;
CREATE TABLE app.future_activation_invites (
  id uuid PRIMARY KEY,
  user_id uuid REFERENCES app.users(id) ON DELETE CASCADE,
  authorized_by uuid REFERENCES app.users(id),
  issuance_generation bigint CHECK(issuance_generation>=0),
  CHECK (authorized_by IS NULL OR issuance_generation IS NOT NULL),
  invited_email text CHECK (invited_email = lower(btrim(invited_email)) AND length(invited_email) BETWEEN 3 AND 254),
  -- O UUID identifica o destino histórico. O lock do destino e o trigger de
  -- encerramento são aplicados antes de liberar o emissor no fim da cadeia.
  target_condominium_id uuid,
  registration_attempts smallint NOT NULL DEFAULT 3 CHECK (registration_attempts BETWEEN 0 AND 3),
  CHECK ((invited_email IS NULL) = (target_condominium_id IS NULL)),
  CHECK (user_id IS NOT NULL OR invited_email IS NOT NULL),
  CHECK (consumed_at IS NULL OR user_id IS NOT NULL),
  verifier bytea NOT NULL CHECK (octet_length(verifier)=32),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at) AND expires_at>created_at),
  remaining_attempts smallint NOT NULL CHECK (remaining_attempts BETWEEN 0 AND 5),
  consumed_at timestamptz
);
CREATE TABLE app.invitation_revocation_fences (
 user_id uuid NOT NULL, condominium_id uuid NOT NULL,
 generation bigint NOT NULL CHECK(generation>=0), PRIMARY KEY(user_id,condominium_id));
ALTER TABLE app.invitation_revocation_fences ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.invitation_revocation_fences FORCE ROW LEVEL SECURITY;
ALTER TABLE app.future_activation_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.future_activation_invites FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.future_activation_invites FROM PUBLIC,app_runtime,app_worker;

GRANT USAGE ON SCHEMA app TO app_activation_consumer, app_activation_exchange;
GRANT USAGE ON SCHEMA app TO app_invite_operator;
GRANT INSERT(id, invited_email, target_condominium_id, verifier, expires_at, remaining_attempts)
  ON app.future_activation_invites TO app_invite_operator;
CREATE POLICY issue_named_invite ON app.future_activation_invites FOR INSERT TO app_invite_operator
  WITH CHECK (user_id IS NULL AND invited_email IS NOT NULL AND consumed_at IS NULL
    AND remaining_attempts BETWEEN 1 AND 5 AND expires_at <= created_at + interval '7 days');
GRANT SELECT(id,email,status,email_verified_at) ON app.users TO app_activation_consumer;
CREATE POLICY activation_find_verified ON app.users FOR SELECT TO app_activation_consumer USING
  (status='active' AND email_verified_at IS NOT NULL AND EXISTS (SELECT FROM app.future_activation_invites i
    WHERE i.invited_email=lower(users.email) AND i.consumed_at IS NULL AND i.expires_at>statement_timestamp()));
GRANT SELECT(user_id,condominium_id,status,role_key,valid_from,valid_until) ON app.memberships TO app_activation_consumer;
CREATE POLICY activation_find_manager ON app.memberships FOR SELECT TO app_activation_consumer USING
  (status='active' AND role_key='manager' AND valid_from<=statement_timestamp()
    AND (valid_until IS NULL OR valid_until>statement_timestamp()));
GRANT CREATE ON SCHEMA app TO app_activation_consumer;
GRANT SELECT (id,user_id,authorized_by,invited_email,target_condominium_id,registration_attempts,verifier,remaining_attempts,expires_at,consumed_at),
      UPDATE (remaining_attempts,registration_attempts,consumed_at,user_id) ON app.future_activation_invites TO app_activation_consumer;
CREATE POLICY activation_consumer_read ON app.future_activation_invites
  FOR SELECT TO app_activation_consumer USING (true);
CREATE POLICY activation_consumer_update ON app.future_activation_invites
  FOR UPDATE TO app_activation_consumer USING (consumed_at IS NULL AND remaining_attempts>0)
  WITH CHECK (remaining_attempts BETWEEN 0 AND 4 OR registration_attempts BETWEEN 0 AND 2);

-- O bloqueio da linha serializa o consumo e a contagem de erros entre processos.
-- A resposta serve apenas à ativação. Nenhuma credencial, autorização ou sessão é criada.
CREATE FUNCTION app.consume_future_activation(p_invite uuid,p_verified_user uuid,p_digest bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog SET row_security=on AS $$
DECLARE
  invitation record;
  checked_at timestamptz;
  matched boolean;
BEGIN
  SELECT id,user_id,authorized_by,invited_email,target_condominium_id,verifier,remaining_attempts,expires_at,consumed_at
    INTO invitation FROM app.future_activation_invites WHERE id=p_invite FOR UPDATE;
  checked_at := clock_timestamp();
  IF invitation.id IS NULL OR invitation.authorized_by IS NOT NULL OR invitation.consumed_at IS NOT NULL OR
     invitation.remaining_attempts=0 OR invitation.expires_at<=checked_at THEN
    RETURN false;
  END IF;
  IF invitation.invited_email IS NULL THEN
    IF invitation.user_id IS DISTINCT FROM p_verified_user THEN RETURN false; END IF;
  ELSIF NOT EXISTS (
    SELECT FROM app.users u JOIN app.memberships m ON m.user_id=u.id
    WHERE u.id=p_verified_user AND lower(u.email)=invitation.invited_email
      AND u.status='active' AND u.email_verified_at IS NOT NULL
      AND m.condominium_id=invitation.target_condominium_id AND m.role_key='manager'
      AND m.status='active' AND m.valid_from<=checked_at AND (m.valid_until IS NULL OR m.valid_until>checked_at)
  ) THEN RETURN false;
  END IF;
  matched := coalesce(p_digest=invitation.verifier,false);
  UPDATE app.future_activation_invites SET remaining_attempts=remaining_attempts-1,
    user_id=CASE WHEN matched THEN p_verified_user ELSE user_id END,
    consumed_at=CASE WHEN matched THEN checked_at ELSE NULL END WHERE id=p_invite;
  RETURN matched;
END;
$$;
REVOKE ALL ON FUNCTION app.consume_future_activation(uuid,uuid,bytea) FROM PUBLIC,app_runtime,app_worker;
GRANT EXECUTE ON FUNCTION app.consume_future_activation(uuid,uuid,bytea) TO app_activation_exchange;
ALTER FUNCTION app.consume_future_activation(uuid,uuid,bytea) OWNER TO app_activation_consumer;
CREATE FUNCTION app.reserve_invited_registration(p_invite uuid,p_email text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET row_security=on AS $$
  WITH claim AS (
    UPDATE app.future_activation_invites SET registration_attempts=registration_attempts-1
    WHERE id=p_invite AND invited_email=lower(btrim(p_email)) AND registration_attempts>0
      AND consumed_at IS NULL AND user_id IS NULL AND remaining_attempts>0 AND expires_at>clock_timestamp()
    RETURNING id
  ) SELECT EXISTS (SELECT FROM claim);
$$;
REVOKE ALL ON FUNCTION app.reserve_invited_registration(uuid,text) FROM PUBLIC,app_runtime,app_worker;
GRANT EXECUTE ON FUNCTION app.reserve_invited_registration(uuid,text) TO app_activation_exchange;
ALTER FUNCTION app.reserve_invited_registration(uuid,text) OWNER TO app_activation_consumer;
REVOKE CREATE ON SCHEMA app FROM app_activation_consumer;
COMMIT;
