BEGIN;
-- Os papéis são criados pelo administrador de papéis antes desta transação.
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN
      ('app_holder_mfa','app_holder_writer','app_holder_reader')
      AND NOT (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit)) <> 3 THEN
    RAISE EXCEPTION 'Papéis técnicos ausentes ou incompatíveis';
  END IF;
  IF EXISTS (
    SELECT FROM pg_auth_members m
    WHERE m.member IN ('app_holder_writer'::regrole,'app_holder_reader'::regrole,'app_holder_mfa'::regrole)
       OR (m.roleid IN ('app_holder_writer'::regrole,'app_holder_reader'::regrole)
           AND m.member <> current_user::regrole)
  ) THEN RAISE EXCEPTION 'Associações inesperadas nos papéis técnicos'; END IF;
END $$;
GRANT USAGE ON SCHEMA app TO app_holder_mfa;
ALTER TABLE app.auth_sessions ADD COLUMN holder_mfa_verified_at timestamptz;
GRANT USAGE ON SCHEMA app TO app_holder_writer, app_holder_reader;
-- CREATE é necessário somente na transferência de ownership dentro desta transação.
GRANT CREATE ON SCHEMA app TO app_holder_writer, app_holder_reader;
GRANT SELECT (id,status,mfa_enabled_at,mfa_secret_ciphertext), UPDATE (id) ON app.users TO app_holder_writer;
-- FOR SHARE exige privilégio de UPDATE. Esta política impede a gravação da linha.
CREATE POLICY holder_challenged_subject ON app.users FOR SELECT TO app_holder_writer
  USING (EXISTS (SELECT FROM app.auth_mfa_challenges hc WHERE hc.user_id=users.id AND hc.consumed_at IS NULL AND hc.attempts<5 AND hc.expires_at>statement_timestamp()));
CREATE POLICY holder_lock_subject ON app.users FOR UPDATE TO app_holder_writer
  USING (EXISTS (SELECT FROM app.auth_mfa_challenges hc WHERE hc.user_id=users.id AND hc.consumed_at IS NULL AND hc.attempts<5 AND hc.expires_at>statement_timestamp())) WITH CHECK (false);
GRANT SELECT ON app.auth_mfa_challenges TO app_holder_writer;
GRANT UPDATE (consumed_at) ON app.auth_mfa_challenges TO app_holder_writer;
GRANT INSERT (user_id,token_hash,expires_at,device_label,last_seen_at,holder_mfa_verified_at)
  ON app.auth_sessions TO app_holder_writer;
GRANT USAGE ON SEQUENCE app.auth_sessions_id_seq TO app_holder_writer;
GRANT EXECUTE ON FUNCTION app.record_mfa_failure(text,integer), app.consume_mfa_recovery_code(uuid,text)
  TO app_holder_writer;

GRANT SELECT (user_id,token_hash,holder_mfa_verified_at,revoked_at,expires_at) ON app.auth_sessions TO app_holder_reader;
GRANT SELECT (id,email,display_name,status,email_verified_at,mfa_enabled_at,mfa_secret_ciphertext)
  ON app.users TO app_holder_reader;
GRANT SELECT (user_id,condominium_id,role_key,status,valid_from,valid_until) ON app.memberships TO app_holder_reader;
GRANT SELECT (user_id,authorized_by,target_condominium_id,consumed_at,issuance_generation) ON app.future_activation_invites TO app_holder_reader;
GRANT SELECT (id,status) ON app.condominiums TO app_holder_reader;
CREATE POLICY holder_active_targets ON app.condominiums FOR SELECT TO app_holder_reader
  USING (status='active' AND EXISTS (SELECT FROM app.memberships m
    WHERE m.condominium_id=condominiums.id));
GRANT SELECT(user_id,condominium_id,generation) ON app.invitation_revocation_fences TO app_holder_reader;
CREATE POLICY holder_visible_fences ON app.invitation_revocation_fences FOR SELECT TO app_holder_reader
 USING(EXISTS(SELECT FROM app.auth_sessions s WHERE s.user_id=invitation_revocation_fences.user_id
   AND s.holder_mfa_verified_at IS NOT NULL AND s.revoked_at IS NULL AND s.expires_at>statement_timestamp()));
CREATE POLICY holder_session_subject ON app.users FOR SELECT TO app_holder_reader
  USING (EXISTS (SELECT FROM app.auth_sessions hs WHERE hs.user_id=users.id AND hs.holder_mfa_verified_at IS NOT NULL AND hs.revoked_at IS NULL AND hs.expires_at>statement_timestamp()));
CREATE POLICY holder_active_memberships ON app.memberships FOR SELECT TO app_holder_reader
  USING (EXISTS (SELECT FROM app.auth_sessions hs WHERE hs.user_id=memberships.user_id AND hs.holder_mfa_verified_at IS NOT NULL AND hs.revoked_at IS NULL AND hs.expires_at>statement_timestamp()) AND status='active' AND valid_from<=statement_timestamp()
    AND (valid_until IS NULL OR valid_until>statement_timestamp()));
CREATE POLICY holder_used_invites ON app.future_activation_invites FOR SELECT TO app_holder_reader
  USING (EXISTS (SELECT FROM app.auth_sessions hs WHERE hs.user_id=future_activation_invites.user_id AND hs.holder_mfa_verified_at IS NOT NULL AND hs.revoked_at IS NULL AND hs.expires_at>statement_timestamp()) AND consumed_at IS NOT NULL);

CREATE FUNCTION app.finish_account_mfa_session(p_challenge text, p_user uuid, p_session text, p_expiry timestamptz,p_recovery text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog AS $$
DECLARE
  subject record;
  challenge app.auth_mfa_challenges%ROWTYPE;
  checked_at timestamptz;
BEGIN
  SELECT id,status,mfa_enabled_at,(mfa_secret_ciphertext IS NOT NULL) AS has_factor
    INTO subject FROM app.users WHERE id=p_user FOR SHARE;
  IF NOT FOUND OR subject.status <> 'active' OR
     subject.mfa_enabled_at IS NULL OR NOT subject.has_factor THEN RETURN false; END IF;

  SELECT * INTO challenge FROM app.auth_mfa_challenges
    WHERE token_hash=p_challenge AND user_id=subject.id FOR UPDATE;
  checked_at := clock_timestamp();
  IF NOT FOUND OR challenge.consumed_at IS NOT NULL OR challenge.expires_at <= checked_at OR
     challenge.attempts >= 5 OR subject.mfa_enabled_at > challenge.created_at OR
     p_expiry IS NULL OR p_expiry <= checked_at THEN RETURN false; END IF;

  IF p_recovery IS NOT NULL AND NOT app.consume_mfa_recovery_code(subject.id,p_recovery) THEN
    PERFORM app.record_mfa_failure(p_challenge,5);
    RETURN false;
  END IF;
  UPDATE app.auth_mfa_challenges SET consumed_at=checked_at WHERE token_hash=p_challenge;
  INSERT INTO app.auth_sessions(user_id,token_hash,expires_at,device_label,last_seen_at,holder_mfa_verified_at)
    VALUES(subject.id,p_session,least(p_expiry,checked_at+interval '30 days'),challenge.device_label,checked_at,checked_at);
  RETURN true;
END;
$$;

CREATE FUNCTION app.resolve_activated_holder(p_session text)
RETURNS TABLE(user_id uuid,email text,display_name text,condominium_ids uuid[]) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog SET row_security=on AS $$
  SELECT u.id,u.email,u.display_name,scope.ids
  FROM app.auth_sessions s JOIN app.users u ON u.id=s.user_id
  CROSS JOIN LATERAL (
    SELECT array_agg(active.condominium_id ORDER BY active.latest_redemption DESC, active.condominium_id) AS ids
    FROM (
      SELECT m.condominium_id, max(i.consumed_at) AS latest_redemption
      FROM app.memberships m JOIN app.future_activation_invites i
        ON i.user_id=m.user_id AND i.target_condominium_id=m.condominium_id
      LEFT JOIN app.invitation_revocation_fences f ON f.user_id=m.user_id AND f.condominium_id=m.condominium_id
      JOIN app.condominiums c ON c.id=m.condominium_id AND c.status='active'
      WHERE m.user_id=u.id AND i.consumed_at IS NOT NULL AND m.role_key='manager'
        AND ((i.authorized_by IS NOT NULL AND f.generation<=i.issuance_generation)
             OR (i.authorized_by IS NULL AND coalesce(f.generation,0)=0))
        AND m.status='active' AND m.valid_from<=statement_timestamp()
        AND (m.valid_until IS NULL OR m.valid_until>statement_timestamp())
      GROUP BY m.condominium_id
    ) active
  ) scope
  WHERE s.token_hash=p_session AND s.holder_mfa_verified_at IS NOT NULL
    AND s.revoked_at IS NULL AND s.expires_at>statement_timestamp()
    AND u.status='active' AND u.email_verified_at IS NOT NULL
    AND u.mfa_enabled_at<=s.holder_mfa_verified_at AND u.mfa_secret_ciphertext IS NOT NULL
    AND cardinality(scope.ids)>0;
$$;
REVOKE ALL ON FUNCTION app.finish_account_mfa_session(text,uuid,text,timestamptz,text),
  app.resolve_activated_holder(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.finish_account_mfa_session(text,uuid,text,timestamptz,text) TO app_holder_mfa;
GRANT EXECUTE ON FUNCTION app.resolve_activated_holder(text) TO app_runtime;
ALTER FUNCTION app.finish_account_mfa_session(text,uuid,text,timestamptz,text) OWNER TO app_holder_writer;
ALTER FUNCTION app.resolve_activated_holder(text) OWNER TO app_holder_reader;
REVOKE CREATE ON SCHEMA app FROM app_holder_writer, app_holder_reader;
COMMIT;
