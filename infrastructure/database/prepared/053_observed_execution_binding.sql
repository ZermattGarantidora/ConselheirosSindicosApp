-- Spec 087 / ADR 0062. PREPARED ONLY. No operational application or positive policy row.
BEGIN;
DO $$ BEGIN
  IF to_regprocedure('app.observed_consumption_matches(text)') IS NULL
     OR to_regprocedure('app.mutate_observed_operation_budget(text,text,text,text,bigint)') IS NULL THEN
    RAISE EXCEPTION 'observed_execution_requires_052';
  END IF;
END; $$;

CREATE TABLE app.observed_execution_bindings (
  consumption_revision text PRIMARY KEY CHECK (consumption_revision ~ '^[a-f0-9]{64}$'),
  execution_revision text NOT NULL CHECK (execution_revision ~ '^[a-f0-9]{64}$'),
  revision text NOT NULL UNIQUE CHECK (revision ~ '^[a-f0-9]{64}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version = 1),
  namespace text NOT NULL DEFAULT 'real-usd' CHECK (namespace = 'real-usd'),
  approval_reference text NOT NULL CHECK (approval_reference ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$'),
  execution_policy jsonb NOT NULL CHECK ((
    jsonb_typeof(execution_policy) = 'object' AND octet_length(execution_policy::text) <= 32768
    AND execution_policy->>'version' = '1'
    AND execution_policy->>'provider' = 'openai'
    AND execution_policy->>'currency' = 'USD'
    AND execution_policy->>'dataPolicyRevision' <> 'synthetic-only'
  ) IS TRUE)
);
ALTER TABLE app.observed_execution_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.observed_execution_bindings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.observed_execution_bindings FROM PUBLIC,app_runtime,app_worker,app_ai_executor,app_observed_ai_executor;
-- Intentionally empty. Each approved consumption revision binds one immutable execution snapshot.
CREATE FUNCTION app.refuse_observed_execution_binding_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog,app AS $$
BEGIN
  RAISE EXCEPTION 'observed_execution_binding_immutable';
END; $$;
REVOKE ALL ON FUNCTION app.refuse_observed_execution_binding_change() FROM PUBLIC;
CREATE TRIGGER observed_execution_binding_immutable
  BEFORE UPDATE OR DELETE ON app.observed_execution_bindings
  FOR EACH ROW EXECUTE FUNCTION app.refuse_observed_execution_binding_change();
CREATE TRIGGER observed_execution_binding_no_truncate
  BEFORE TRUNCATE ON app.observed_execution_bindings
  FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_observed_execution_binding_change();

CREATE FUNCTION app.observed_execution_binding_matches(
  p_binding_text text,p_execution_text text,p_consumption_text text
) RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog,app SET row_security = off AS $$
  SELECT COALESCE((SELECT
    app.observed_consumption_matches(p_consumption_text)
    AND b.consumption_revision = p_consumption_text::jsonb->>'revision'
    AND b.execution_policy = p_execution_text::jsonb
    AND b.execution_policy->>'version' = '1'
    AND b.execution_policy->>'provider' = 'openai'
    AND b.execution_policy->>'currency' = 'USD'
    AND b.execution_policy->>'dataPolicyRevision' <> 'synthetic-only'
    AND b.execution_policy->>'dataPolicyRevision' = p_consumption_text::jsonb->>'dataPolicyRevision'
    AND b.execution_policy->>'expiresAt' = p_consumption_text::jsonb->>'expiresAt'
    AND b.execution_policy->'allowedUserIds' = p_consumption_text::jsonb->'allowedUserIds'
    AND jsonb_build_object('version',b.version,'namespace',b.namespace,
      'approvalReference',b.approval_reference,'executionPolicyRevision',b.execution_revision,
      'consumptionPolicyRevision',b.consumption_revision,'revision',b.revision) = p_binding_text::jsonb
    FROM app.observed_execution_bindings b
    WHERE b.consumption_revision = p_consumption_text::jsonb->>'revision'),false);
$$;
REVOKE ALL ON FUNCTION app.observed_execution_binding_matches(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.observed_execution_binding_matches(text,text,text) TO app_runtime,app_worker;

CREATE FUNCTION app.observed_execution_request_is_current(
  p_binding_text text,p_execution_text text,p_consumption_text text,p_request_text text
) RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog,app SET row_security = off AS $$
  SELECT COALESCE(
    app.observed_execution_binding_matches(p_binding_text,p_execution_text,p_consumption_text)
    AND p_request_text::jsonb->>'kind' IN ('setup','question','upload')
    AND p_request_text::jsonb->>'policyRevision' = p_consumption_text::jsonb->>'revision'
    AND p_request_text::jsonb->>'maximumCostMicrounits' =
      p_execution_text::jsonb->'maximumCostMicrounits'->>(p_request_text::jsonb->>'kind')
    AND p_request_text::jsonb->'scope'->>'userId' = app.current_user_id()::text
    AND (p_execution_text::jsonb->'allowedUserIds') ? app.current_user_id()::text
    AND EXISTS (SELECT 1 FROM app.users u WHERE u.id=app.current_user_id() AND u.status='active')
    AND (
      (p_request_text::jsonb->'scope'->>'kind'='account'
        AND p_request_text::jsonb->>'kind'='setup' AND app.current_condominium_id() IS NULL)
      OR
      (p_request_text::jsonb->'scope'->>'kind'='tenant'
        AND p_request_text::jsonb->'scope'->>'condominiumId'=app.current_condominium_id()::text
        AND EXISTS (
          SELECT 1 FROM app.memberships m JOIN app.condominiums c ON c.id=m.condominium_id
          WHERE m.user_id=app.current_user_id() AND m.condominium_id=app.current_condominium_id()
            AND m.status='active' AND c.status='active'
            AND m.valid_from<=clock_timestamp() AND (m.valid_until IS NULL OR m.valid_until>clock_timestamp())
            AND m.revision=p_request_text::jsonb->'scope'->>'membershipRevision'
            AND (p_request_text::jsonb->>'kind'<>'upload' OR m.role_key='manager')
        ))
    ),false);
$$;
REVOKE ALL ON FUNCTION app.observed_execution_request_is_current(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.observed_execution_request_is_current(text,text,text,text) TO app_runtime,app_worker;
COMMIT;
