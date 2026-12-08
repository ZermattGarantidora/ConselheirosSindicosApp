BEGIN;

-- Extensão da 051; não habilita política nem muda permissões existentes.
ALTER TABLE app.large_original_policy
  ADD COLUMN admission_mode text NOT NULL DEFAULT 'exact_original'
    CHECK (admission_mode IN ('exact_original', 'authorized_member'));

CREATE OR REPLACE FUNCTION app.assert_controlled_large_original()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, app AS $$
DECLARE
  v_bytes bigint := octet_length(NEW.content);
  v_hash text;
  v_allowed boolean;
BEGIN
  IF v_bytes <= 26214400 THEN RETURN NEW; END IF;
  IF v_bytes > 167772160 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'O original excede o limite documental autorizado.';
  END IF;
  v_hash := encode(sha256(NEW.content), 'hex');
  SELECT true INTO v_allowed
    FROM app.large_original_policy AS policy
    WHERE policy.singleton AND policy.enabled AND policy.maximum_bytes >= v_bytes
      AND NEW.condominium_id = app.current_condominium_id()
      AND NEW.created_by_user_id = app.current_user_id()
      AND (
        policy.admission_mode = 'authorized_member'
        OR EXISTS (
          SELECT 1 FROM app.large_original_authorizations AS approved_original
          WHERE approved_original.condominium_id = NEW.condominium_id
            AND approved_original.uploaded_by_user_id = NEW.created_by_user_id
            AND approved_original.content_sha256 = v_hash
            AND approved_original.size_bytes = v_bytes
            AND approved_original.valid_from <= clock_timestamp()
            AND approved_original.valid_until > clock_timestamp()
        )
      );
  IF v_allowed IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'O original excede o limite documental autorizado.';
  END IF;
  -- INSERT/UPDATE continuam sujeitos às políticas RLS originais de membership da 021.
  RETURN NEW;
END $$;
COMMIT;
