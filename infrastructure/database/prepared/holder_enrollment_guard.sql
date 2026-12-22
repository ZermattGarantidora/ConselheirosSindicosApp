BEGIN;
-- Installed only inside the guarded candidate chain. Existing setup helpers retain their owners.
CREATE FUNCTION app.guard_pending_holder_mfa() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.mfa_enabled_at IS NOT NULL AND (NEW.mfa_secret_ciphertext IS NULL OR OLD.mfa_secret_ciphertext IS NULL OR
     NEW.mfa_secret_ciphertext IS DISTINCT FROM OLD.mfa_secret_ciphertext OR NEW.status<>'active' OR NEW.email_verified_at IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='P1401', MESSAGE='Configuração MFA indisponível';
  END IF;
  IF NEW.mfa_secret_ciphertext IS NOT NULL THEN
    IF OLD.mfa_enabled_at IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE='P1401', MESSAGE='Configuração MFA já concluída';
    END IF;
    IF NEW.mfa_enabled_at IS NOT NULL AND
       current_setting('app.enrolling_factor',true) IS DISTINCT FROM
         encode(sha256(convert_to(OLD.mfa_secret_ciphertext,'UTF8')),'hex') THEN
      RAISE EXCEPTION USING ERRCODE='P1401', MESSAGE='Configuração MFA substituída';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app.guard_pending_holder_mfa() FROM PUBLIC;
CREATE TRIGGER holder_mfa_enrollment_guard BEFORE UPDATE OF mfa_enabled_at,mfa_secret_ciphertext
ON app.users FOR EACH ROW EXECUTE FUNCTION app.guard_pending_holder_mfa();

CREATE FUNCTION app.enable_pending_holder_mfa(p_token text,p_checked_factor text,p_codes text[])
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  IF p_checked_factor IS NULL OR p_checked_factor='' THEN RETURN false; END IF;
  PERFORM set_config('app.enrolling_factor',encode(sha256(convert_to(p_checked_factor,'UTF8')),'hex'),true);
  IF NOT app.enable_account_mfa(p_token,p_codes) THEN RETURN false; END IF;
  PERFORM app.revoke_other_auth_sessions(p_token);
  RETURN true;
EXCEPTION WHEN SQLSTATE 'P1401' THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION app.enable_pending_holder_mfa(text,text,text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.enable_pending_holder_mfa(text,text,text[]) TO app_runtime;
COMMIT;
