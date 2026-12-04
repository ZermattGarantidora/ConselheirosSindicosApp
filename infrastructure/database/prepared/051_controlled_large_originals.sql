BEGIN;

-- Preparação somente: nenhuma aprovação positiva ou ativação é criada aqui.
-- O proprietário que aplica a migration conserva a administração; nenhum papel novo é criado.
DO $$ BEGIN
  IF current_user IN ('app_runtime', 'app_worker', 'app_ai_executor') THEN
    RAISE EXCEPTION 'A preparação documental exige o proprietário de migrations.';
  END IF;
END $$;

CREATE TABLE app.large_original_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  maximum_bytes bigint NOT NULL DEFAULT 167772160
    CHECK (maximum_bytes BETWEEN 26214401 AND 167772160),
  approval_reference text,
  CHECK (NOT enabled OR (approval_reference IS NOT NULL AND length(trim(approval_reference)) > 0))
);
INSERT INTO app.large_original_policy (singleton, enabled) VALUES (true, false);

CREATE TABLE app.large_original_authorizations (
  condominium_id uuid NOT NULL REFERENCES app.condominiums (id) ON DELETE CASCADE,
  uploaded_by_user_id uuid NOT NULL REFERENCES app.users (id) ON DELETE CASCADE,
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 26214401 AND 167772160),
  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  approval_reference text NOT NULL CHECK (length(trim(approval_reference)) > 0),
  PRIMARY KEY (condominium_id, uploaded_by_user_id, content_sha256),
  CHECK (valid_until > valid_from)
);

ALTER TABLE app.large_original_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.large_original_policy FORCE ROW LEVEL SECURITY;
ALTER TABLE app.large_original_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.large_original_authorizations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.large_original_policy, app.large_original_authorizations FROM PUBLIC, app_runtime, app_worker;
GRANT SELECT ON app.large_original_policy, app.large_original_authorizations TO app_runtime;

CREATE POLICY large_original_policy_owner ON app.large_original_policy
  FOR ALL TO CURRENT_USER USING (true) WITH CHECK (true);
CREATE POLICY large_original_authorizations_owner ON app.large_original_authorizations
  FOR ALL TO CURRENT_USER USING (true) WITH CHECK (true);
CREATE POLICY large_original_policy_runtime_read ON app.large_original_policy
  FOR SELECT TO app_runtime USING (true);
CREATE POLICY large_original_authorizations_runtime_read ON app.large_original_authorizations
  FOR SELECT TO app_runtime USING (
    condominium_id = app.current_condominium_id()
    AND uploaded_by_user_id = app.current_user_id()
  );

-- Invoker: preserva o papel do remetente e as políticas RLS existentes. Não é SECURITY DEFINER.
CREATE FUNCTION app.assert_controlled_large_original()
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
    JOIN app.large_original_authorizations AS approved_original
      ON approved_original.condominium_id = NEW.condominium_id
     AND approved_original.uploaded_by_user_id = NEW.created_by_user_id
     AND approved_original.content_sha256 = v_hash
     AND approved_original.size_bytes = v_bytes
    WHERE policy.singleton AND policy.enabled AND policy.maximum_bytes >= v_bytes
      AND approved_original.valid_from <= clock_timestamp()
      AND approved_original.valid_until > clock_timestamp()
      AND NEW.condominium_id = app.current_condominium_id()
      AND NEW.created_by_user_id = app.current_user_id();
  IF v_allowed IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'O original excede o limite documental autorizado.';
  END IF;
  -- A política INSERT original da 021 continua verificando membership atual e papel manager.
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app.assert_controlled_large_original() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.assert_controlled_large_original() TO app_runtime;

CREATE TRIGGER controlled_large_original_before_write
  BEFORE INSERT OR UPDATE OF content ON app.document_original_contents
  FOR EACH ROW EXECUTE FUNCTION app.assert_controlled_large_original();

ALTER TABLE app.document_original_contents
  DROP CONSTRAINT document_original_contents_content_check,
  ADD CONSTRAINT document_original_contents_content_admission_check
    CHECK (octet_length(content) BETWEEN 1 AND 167772160);

-- Rollback operacional: disabled bloqueia novos grandes e conserva leitura dos existentes.
-- Não reintroduzir CHECK 25 MiB se já houver grandes; nunca apagá-los para permitir downgrade.
COMMIT;
