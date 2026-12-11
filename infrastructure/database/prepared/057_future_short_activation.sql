BEGIN;
CREATE TABLE app.future_activation_invites (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  verifier bytea NOT NULL CHECK (octet_length(verifier)=32),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at) AND expires_at>created_at),
  remaining_attempts smallint NOT NULL CHECK (remaining_attempts BETWEEN 0 AND 5),
  consumed_at timestamptz
);
ALTER TABLE app.future_activation_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.future_activation_invites FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.future_activation_invites FROM PUBLIC,app_runtime,app_worker;

-- O bloqueio da linha serializa o consumo e a contagem de erros entre processos.
-- A resposta serve apenas à ativação. Nenhuma credencial, autorização ou sessão é criada.
CREATE FUNCTION app.consume_future_activation(p_invite uuid,p_verified_user uuid,p_digest bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,app SET row_security=off AS $$
DECLARE
  invitation app.future_activation_invites%ROWTYPE;
  checked_at timestamptz;
  matched boolean;
BEGIN
  SELECT * INTO invitation FROM app.future_activation_invites WHERE id=p_invite AND user_id=p_verified_user FOR UPDATE;
  checked_at := clock_timestamp();
  IF invitation.id IS NULL OR invitation.consumed_at IS NOT NULL OR
     invitation.remaining_attempts=0 OR invitation.expires_at<=checked_at THEN
    RETURN false;
  END IF;
  matched := coalesce(p_digest=invitation.verifier,false);
  UPDATE app.future_activation_invites SET remaining_attempts=remaining_attempts-1,
    consumed_at=CASE WHEN matched THEN checked_at ELSE NULL END WHERE id=p_invite;
  RETURN matched;
END;
$$;
REVOKE ALL ON FUNCTION app.consume_future_activation(uuid,uuid,bytea) FROM PUBLIC,app_runtime,app_worker;
COMMIT;
