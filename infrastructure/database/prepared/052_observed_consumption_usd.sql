-- Spec 011/RQ-1108, Spec 072/RQ-7211, ADR 0061. PREPARED ONLY; not applied.
-- Namespace USD observe. No policy INSERT, activation, conversion or legacy receipt rewrite.
BEGIN;

CREATE TABLE app.observed_consumption_policy (
  singleton boolean NOT NULL UNIQUE DEFAULT true CHECK (singleton),
  namespace text PRIMARY KEY DEFAULT 'real-usd' CHECK (namespace='real-usd'),
  version integer NOT NULL DEFAULT 3 CHECK (version=3),
  monetary_mode text NOT NULL DEFAULT 'observe' CHECK (monetary_mode='observe'),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency='USD'),
  enabled boolean NOT NULL DEFAULT false,
  revision text NOT NULL CHECK (revision ~ '^[a-f0-9]{64}$'),
  approval_reference text NOT NULL CHECK (approval_reference ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$'),
  data_policy_revision text NOT NULL CHECK (data_policy_revision ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$' AND data_policy_revision<>'synthetic-only'),
  starts_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at>starts_at),
  allowed_user_ids uuid[] NOT NULL CHECK (cardinality(allowed_user_ids) BETWEEN 1 AND 100 AND array_position(allowed_user_ids,NULL) IS NULL),
  scope_daily_operations bigint NOT NULL CHECK (scope_daily_operations BETWEEN 1 AND 1000000000000),
  global_daily_operations bigint NOT NULL CHECK (global_daily_operations BETWEEN 1 AND 1000000000000),
  scope_concurrent bigint NOT NULL CHECK (scope_concurrent BETWEEN 1 AND 1000000000000),
  global_concurrent bigint NOT NULL CHECK (global_concurrent BETWEEN 1 AND 1000000000000)
);
-- Intentionally empty. A separately approved operator policy is required, never invented by migration.
ALTER TABLE app.observed_consumption_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.observed_consumption_policy FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.observed_consumption_policy FROM PUBLIC,app_runtime,app_worker,app_ai_executor;

CREATE TABLE app.observed_operation_receipts (LIKE app.operation_budget_receipts INCLUDING ALL);
ALTER TABLE app.observed_operation_receipts ADD CONSTRAINT observed_receipt_usd CHECK (currency='USD');
ALTER TABLE app.observed_operation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.observed_operation_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.observed_operation_receipts FROM PUBLIC,app_runtime,app_worker,app_ai_executor;

-- Identity metadata only. No domain foreign key/cascade, payload, document, result or open token.
CREATE TABLE app.operation_consumption_identities (
  scope_key text NOT NULL CHECK (scope_key ~ '^(account|tenant):[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'),
  operation_id uuid NOT NULL,
  namespace text NOT NULL CHECK (namespace IN ('legacy','real-usd')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(scope_key,operation_id)
);
CREATE TABLE app.hosted_consumption_identities (
  condominium_id uuid NOT NULL,
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  namespace text NOT NULL CHECK (namespace IN ('legacy','real-usd')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(condominium_id,request_hash)
);
ALTER TABLE app.operation_consumption_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.operation_consumption_identities FORCE ROW LEVEL SECURITY;
ALTER TABLE app.hosted_consumption_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.hosted_consumption_identities FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.operation_consumption_identities,app.hosted_consumption_identities FROM PUBLIC,app_runtime,app_worker,app_ai_executor;

-- Dedicated role is prepared, never granted to a login or inherited by the legacy roles.
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='app_observed_ai_executor') THEN
    CREATE ROLE app_observed_ai_executor NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='app_observed_ai_executor' AND
    (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication)) OR
    EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member OR r.oid=m.roleid WHERE r.rolname='app_observed_ai_executor') THEN
    RAISE EXCEPTION 'observed_role_conflict';
  END IF;
END; $$;
GRANT USAGE ON SCHEMA app TO app_observed_ai_executor;
REVOKE ALL ON app.observed_consumption_policy,app.observed_operation_receipts,
  app.operation_consumption_identities,app.hosted_consumption_identities FROM app_observed_ai_executor;

CREATE FUNCTION app.observed_consumption_is_current(p_revision text,p_currency text,p_mode text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,app SET row_security=off AS $$
  SELECT COALESCE((SELECT enabled AND namespace='real-usd' AND version=3
    AND revision=p_revision AND currency=p_currency AND currency='USD'
    AND monetary_mode=p_mode AND monetary_mode='observe'
    AND starts_at<=clock_timestamp() AND expires_at>clock_timestamp()
    AND scope_daily_operations>0 AND global_daily_operations>0 AND scope_concurrent>0 AND global_concurrent>0
    FROM app.observed_consumption_policy WHERE singleton),false);
$$;
REVOKE ALL ON FUNCTION app.observed_consumption_is_current(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.observed_consumption_is_current(text,text,text) TO app_runtime,app_worker,app_observed_ai_executor;

-- Boolean admission only: the injected manifest must match every persisted policy field.
CREATE FUNCTION app.observed_consumption_matches(p_policy_text text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,app SET row_security=off AS $$
  SELECT COALESCE((SELECT app.observed_consumption_is_current(revision,'USD','observe') AND
    jsonb_build_object('version',version,'namespace',namespace,'monetaryMode',monetary_mode,
      'currency',currency,'enabled',enabled,'revision',revision,'approvalReference',approval_reference,
      'dataPolicyRevision',data_policy_revision,
      'startsAt',to_char(starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'expiresAt',to_char(expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'allowedUserIds',to_jsonb(allowed_user_ids),'scopeDailyOperations',scope_daily_operations,
      'globalDailyOperations',global_daily_operations,'scopeConcurrent',scope_concurrent,
      'globalConcurrent',global_concurrent) = p_policy_text::jsonb
    FROM app.observed_consumption_policy WHERE singleton),false);
$$;
REVOKE ALL ON FUNCTION app.observed_consumption_matches(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.observed_consumption_matches(text) TO app_runtime,app_worker,app_observed_ai_executor;

CREATE TABLE app.observed_hosted_call_control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  last_seen_at bigint NOT NULL CHECK(last_seen_at>=0)
);
INSERT INTO app.observed_hosted_call_control(singleton,last_seen_at) VALUES(true,0);
CREATE TABLE app.observed_hosted_call_daily (
  period date NOT NULL,
  currency text NOT NULL CHECK(currency='USD'),
  committed bigint NOT NULL CHECK(committed BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY(period,currency)
);
CREATE TABLE app.observed_hosted_call_records (
  condominium_id uuid NOT NULL,
  request_hash text NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK ((jsonb_typeof(record)='object'
    AND record->>'condominiumId'=condominium_id::text AND record->>'requestHash'=request_hash
    AND record->>'currency'='USD' AND jsonb_typeof(record->'documentVersionIds')='array'
    AND record->>'policyRevision' ~ '^[a-f0-9]{64}$'
    AND record->>'status' IN ('reserved','dispatched','completed','uncertain','cancelled','invalidated')
    AND octet_length(record::text)<=1100000) IS TRUE),
  PRIMARY KEY(condominium_id,request_hash)
);
ALTER TABLE app.observed_hosted_call_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.observed_hosted_call_control FORCE ROW LEVEL SECURITY;
ALTER TABLE app.observed_hosted_call_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.observed_hosted_call_daily FORCE ROW LEVEL SECURITY;
ALTER TABLE app.observed_hosted_call_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.observed_hosted_call_records FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.observed_hosted_call_control,app.observed_hosted_call_daily,app.observed_hosted_call_records FROM PUBLIC,app_runtime,app_worker,app_ai_executor,app_observed_ai_executor;
CREATE POLICY observed_hosted_control_executor ON app.observed_hosted_call_control TO app_observed_ai_executor USING(true) WITH CHECK(true);
CREATE POLICY observed_hosted_daily_executor ON app.observed_hosted_call_daily TO app_observed_ai_executor USING(true) WITH CHECK(true);
GRANT EXECUTE ON FUNCTION app.hosted_call_scope_active(uuid) TO app_observed_ai_executor;
CREATE POLICY observed_hosted_records_executor ON app.observed_hosted_call_records TO app_observed_ai_executor
  USING(condominium_id=app.current_condominium_id() AND app.hosted_call_scope_active(condominium_id))
  WITH CHECK(condominium_id=app.current_condominium_id() AND app.hosted_call_scope_active(condominium_id));
GRANT SELECT,UPDATE ON app.observed_hosted_call_control TO app_observed_ai_executor;
GRANT SELECT,INSERT,UPDATE ON app.observed_hosted_call_daily,app.observed_hosted_call_records TO app_observed_ai_executor;

-- Serialize migration against old writers before taking the metadata snapshot and installing guards.
LOCK TABLE app.operation_budget_receipts,app.hosted_call_records IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO app.operation_consumption_identities(scope_key,operation_id,namespace)
  SELECT scope_key,operation_id,'legacy' FROM app.operation_budget_receipts;
INSERT INTO app.hosted_consumption_identities(condominium_id,request_hash,namespace)
  SELECT condominium_id,request_hash,'legacy' FROM app.hosted_call_records;

CREATE FUNCTION app.guard_operation_consumption_identity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app SET row_security=off AS $$
DECLARE v_namespace text; v_inserted boolean; v_exists boolean;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.scope_key IS DISTINCT FROM OLD.scope_key OR NEW.operation_id IS DISTINCT FROM OLD.operation_id
      OR NEW.currency IS DISTINCT FROM OLD.currency OR NEW.fingerprint IS DISTINCT FROM OLD.fingerprint
      OR NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id OR NEW.request IS DISTINCT FROM OLD.request THEN
      RAISE EXCEPTION 'budget_conflict';
    END IF;
    RETURN NEW;
  END IF;
  INSERT INTO app.operation_consumption_identities(scope_key,operation_id,namespace)
    VALUES(NEW.scope_key,NEW.operation_id,TG_ARGV[0]) ON CONFLICT DO NOTHING;
  v_inserted := FOUND;
  SELECT namespace INTO STRICT v_namespace FROM app.operation_consumption_identities
    WHERE scope_key=NEW.scope_key AND operation_id=NEW.operation_id;
  IF v_namespace<>TG_ARGV[0] THEN RAISE EXCEPTION 'budget_conflict'; END IF;
  IF NOT v_inserted THEN
    IF TG_ARGV[0]='legacy' THEN
      SELECT EXISTS(SELECT 1 FROM app.operation_budget_receipts WHERE scope_key=NEW.scope_key AND operation_id=NEW.operation_id) INTO v_exists;
    ELSE
      SELECT EXISTS(SELECT 1 FROM app.observed_operation_receipts WHERE scope_key=NEW.scope_key AND operation_id=NEW.operation_id) INTO v_exists;
    END IF;
    IF NOT v_exists THEN RAISE EXCEPTION 'budget_unknown'; END IF;
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION app.guard_operation_consumption_identity() FROM PUBLIC;
CREATE TRIGGER legacy_operation_consumption_identity BEFORE INSERT OR UPDATE ON app.operation_budget_receipts
  FOR EACH ROW EXECUTE FUNCTION app.guard_operation_consumption_identity('legacy');
CREATE TRIGGER observed_operation_consumption_identity BEFORE INSERT OR UPDATE ON app.observed_operation_receipts
  FOR EACH ROW EXECUTE FUNCTION app.guard_operation_consumption_identity('real-usd');

CREATE FUNCTION app.guard_hosted_consumption_identity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app SET row_security=off AS $$
DECLARE v_namespace text; v_inserted boolean; v_exists boolean;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.condominium_id IS DISTINCT FROM OLD.condominium_id OR NEW.request_hash IS DISTINCT FROM OLD.request_hash THEN
      RAISE EXCEPTION 'call_policy_conflict';
    END IF;
    RETURN NEW;
  END IF;
  INSERT INTO app.hosted_consumption_identities(condominium_id,request_hash,namespace)
    VALUES(NEW.condominium_id,NEW.request_hash,TG_ARGV[0]) ON CONFLICT DO NOTHING;
  v_inserted := FOUND;
  SELECT namespace INTO STRICT v_namespace FROM app.hosted_consumption_identities
    WHERE condominium_id=NEW.condominium_id AND request_hash=NEW.request_hash;
  IF v_namespace<>TG_ARGV[0] THEN RAISE EXCEPTION 'call_policy_conflict'; END IF;
  IF NOT v_inserted THEN
    IF TG_ARGV[0]='legacy' THEN
      SELECT EXISTS(SELECT 1 FROM app.hosted_call_records WHERE condominium_id=NEW.condominium_id AND request_hash=NEW.request_hash) INTO v_exists;
    ELSE
      SELECT EXISTS(SELECT 1 FROM app.observed_hosted_call_records WHERE condominium_id=NEW.condominium_id AND request_hash=NEW.request_hash) INTO v_exists;
    END IF;
    IF NOT v_exists THEN RAISE EXCEPTION 'call_uncertain'; END IF;
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION app.guard_hosted_consumption_identity() FROM PUBLIC;
CREATE TRIGGER legacy_hosted_consumption_identity BEFORE INSERT OR UPDATE ON app.hosted_call_records
  FOR EACH ROW EXECUTE FUNCTION app.guard_hosted_consumption_identity('legacy');
CREATE TRIGGER observed_hosted_consumption_identity BEFORE INSERT OR UPDATE ON app.observed_hosted_call_records
  FOR EACH ROW EXECUTE FUNCTION app.guard_hosted_consumption_identity('real-usd');

CREATE OR REPLACE FUNCTION app.mutate_observed_operation_budget(
  p_action text, p_request_text text, p_token_hash text, p_output_hash text, p_actual_cost bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, app AS $$
DECLARE
  v_request jsonb := p_request_text::jsonb;
  v_scope jsonb := v_request->'scope';
  v_user uuid := app.current_user_id();
  v_condo uuid := app.current_condominium_id();
  v_key text;
  v_id uuid;
  v_fingerprint text;
  v_policy app.observed_consumption_policy%ROWTYPE;
  v_row app.observed_operation_receipts%ROWTYPE;
  v_time timestamptz;
  v_day date;
  v_amount bigint;
  v_count bigint;
  v_local_count bigint;
  v_exists boolean;
  v_active bigint;
  v_local_active bigint;
  v_claimed boolean := false;
BEGIN
  IF p_action IS NULL OR p_request_text IS NULL OR p_action NOT IN ('reserve','start','complete','cancel','unknown') OR v_user IS NULL
    OR jsonb_typeof(v_request) IS DISTINCT FROM 'object' OR jsonb_typeof(v_scope) IS DISTINCT FROM 'object'
    OR jsonb_typeof(v_request->'kind') IS DISTINCT FROM 'string'
    OR jsonb_typeof(v_request->'payloadHash') IS DISTINCT FROM 'string'
    OR jsonb_typeof(v_request->'policyRevision') IS DISTINCT FROM 'string'
    OR jsonb_typeof(v_request->'operationId') IS DISTINCT FROM 'string'
    OR jsonb_typeof(v_request->'maximumCostMicrounits') IS DISTINCT FROM 'number'
    OR v_request->'scope'->>'userId' IS DISTINCT FROM v_user::text
    OR NOT (v_request ?& ARRAY['scope','operationId','kind','payloadHash','policyRevision','maximumCostMicrounits'])
    OR EXISTS(SELECT 1 FROM jsonb_object_keys(v_request) k WHERE k NOT IN ('scope','operationId','kind','payloadHash','policyRevision','maximumCostMicrounits'))
    OR v_request->>'kind' NOT IN ('setup','upload','question','pdf_ocr','photo_ocr','photo_analysis','batch_synthesis','embedding','document_write','document_review','document_improvement','audio_transcription','audio_minutes_write','audio_minutes_review')
    OR v_request->>'payloadHash' !~ '^[a-f0-9]{64}$' OR v_request->>'policyRevision' !~ '^[a-f0-9]{64}$'
    OR v_request->>'operationId' !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    OR v_request->>'maximumCostMicrounits' !~ '^[0-9]+$' THEN RAISE EXCEPTION 'budget_denied'; END IF;
  v_id := (v_request->>'operationId')::uuid;
  v_amount := (v_request->>'maximumCostMicrounits')::bigint;
  IF v_amount NOT BETWEEN 0 AND 1000000000000 THEN RAISE EXCEPTION 'budget_denied'; END IF;
  IF v_scope->>'kind'='account' AND v_condo IS NULL AND v_request->>'kind'='setup'
    AND v_scope ?& ARRAY['kind','userId'] AND NOT EXISTS(SELECT 1 FROM jsonb_object_keys(v_scope) k WHERE k NOT IN ('kind','userId')) THEN
    v_key := 'account:'||v_user::text;
  ELSIF v_scope->>'kind'='tenant' AND v_condo IS NOT NULL AND v_scope->>'condominiumId'=v_condo::text
    AND v_scope ?& ARRAY['kind','userId','condominiumId','membershipRevision']
    AND length(v_scope->>'membershipRevision') BETWEEN 1 AND 160
    AND NOT EXISTS(SELECT 1 FROM jsonb_object_keys(v_scope) k WHERE k NOT IN ('kind','userId','condominiumId','membershipRevision')) THEN
    v_key := 'tenant:'||v_condo::text;
  ELSE RAISE EXCEPTION 'budget_denied'; END IF;

  -- All mutations share this lock: no independent replica can oversubscribe or claim twice.
  SELECT * INTO STRICT v_policy FROM app.observed_consumption_policy WHERE singleton FOR UPDATE;
  v_time := clock_timestamp();
  v_day := (v_time AT TIME ZONE 'UTC')::date;
  IF EXISTS(SELECT 1 FROM app.observed_operation_receipts WHERE updated_at>v_time) THEN RAISE EXCEPTION 'budget_unavailable'; END IF;
  IF p_action NOT IN ('complete','unknown') THEN
    IF NOT EXISTS(SELECT 1 FROM app.users WHERE id=v_user AND status='active') THEN RAISE EXCEPTION 'budget_denied'; END IF;
    IF v_condo IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM app.memberships m JOIN app.condominiums c ON c.id=m.condominium_id
      WHERE m.user_id=v_user AND m.condominium_id=v_condo AND m.status='active' AND c.status='active'
        AND m.valid_from<=v_time AND (m.valid_until IS NULL OR m.valid_until>v_time)
        AND m.revision=v_scope->>'membershipRevision'
        AND (v_request->>'kind' NOT IN ('upload','document_write','document_review','document_improvement','audio_transcription','audio_minutes_write','audio_minutes_review') OR m.role_key='manager')
    ) THEN RAISE EXCEPTION 'budget_denied'; END IF;
  END IF;
  IF p_action IN ('reserve','start') AND (NOT v_policy.enabled OR v_request->>'policyRevision'<>v_policy.revision
    OR NOT app.observed_consumption_is_current(v_policy.revision,'USD','observe')
    OR NOT (v_user = ANY(v_policy.allowed_user_ids))
    OR LEAST(v_policy.scope_daily_operations,v_policy.global_daily_operations,v_policy.scope_concurrent,v_policy.global_concurrent)<1
    OR EXISTS(SELECT 1 FROM app.observed_operation_receipts WHERE currency<>v_policy.currency))
    THEN RAISE EXCEPTION 'budget_denied'; END IF;
  v_fingerprint := encode(sha256(convert_to(p_request_text,'UTF8')),'hex');
  SELECT * INTO v_row FROM app.observed_operation_receipts WHERE scope_key=v_key AND operation_id=v_id;
  v_exists := FOUND;
  IF v_exists AND (v_row.owner_user_id<>v_user OR v_row.fingerprint<>v_fingerprint) THEN RAISE EXCEPTION 'budget_conflict'; END IF;
  IF v_exists AND NOT EXISTS(SELECT 1 FROM app.operation_consumption_identities
    WHERE scope_key=v_key AND operation_id=v_id AND namespace='real-usd') THEN RAISE EXCEPTION 'budget_unavailable'; END IF;
  IF NOT v_exists AND EXISTS(SELECT 1 FROM app.operation_consumption_identities
    WHERE scope_key=v_key AND operation_id=v_id) THEN RAISE EXCEPTION 'budget_unknown'; END IF;
  IF NOT v_exists AND p_action='reserve' THEN
    SELECT count(*) FILTER(WHERE day=v_day),
      count(*) FILTER(WHERE day=v_day AND scope_key=v_key),
      count(*) FILTER(WHERE state IN ('reserved','started','unknown')),
      count(*) FILTER(WHERE scope_key=v_key AND state IN ('reserved','started','unknown'))
    INTO v_count,v_local_count,v_active,v_local_active FROM app.observed_operation_receipts;
    IF v_count>=v_policy.global_daily_operations OR v_local_count>=v_policy.scope_daily_operations
      OR v_active>=v_policy.global_concurrent OR v_local_active>=v_policy.scope_concurrent
      THEN RAISE EXCEPTION 'budget_limit'; END IF;
    INSERT INTO app.observed_operation_receipts(scope_key,operation_id,owner_user_id,condominium_id,request,fingerprint,state,day,created_at,updated_at,currency)
      VALUES(v_key,v_id,v_user,v_condo,v_request,v_fingerprint,'reserved',v_day,v_time,v_time,v_policy.currency) RETURNING * INTO v_row;
  ELSIF v_row.operation_id IS NULL THEN RAISE EXCEPTION 'budget_denied'; END IF;

  IF p_action='start' AND v_row.state='reserved' THEN
    IF v_row.day<>v_day OR p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'budget_denied'; END IF;
    v_row.state := 'started'; v_row.token_hash := p_token_hash; v_claimed := true;
  ELSIF p_action='cancel' THEN
    IF v_row.state NOT IN ('reserved','cancelled') THEN RAISE EXCEPTION 'budget_conflict'; END IF;
    v_row.state := 'cancelled';
  ELSIF p_action IN ('complete','unknown') THEN
    IF p_token_hash IS NULL OR v_row.token_hash IS DISTINCT FROM p_token_hash THEN RAISE EXCEPTION 'budget_denied'; END IF;
    IF p_action='unknown' THEN
      IF v_row.state NOT IN ('started','unknown') THEN RAISE EXCEPTION 'budget_conflict'; END IF;
      v_row.state := 'unknown';
    ELSE
      IF p_output_hash IS NULL OR p_output_hash !~ '^[a-f0-9]{64}$' OR p_actual_cost IS NULL
        OR p_actual_cost NOT BETWEEN 0 AND (v_row.request->>'maximumCostMicrounits')::bigint THEN RAISE EXCEPTION 'budget_conflict'; END IF;
      IF v_row.state='completed' THEN
        IF v_row.output_hash<>p_output_hash OR v_row.actual_cost<>p_actual_cost THEN RAISE EXCEPTION 'budget_conflict'; END IF;
      ELSIF v_row.state='started' THEN
        v_row.state := 'completed'; v_row.output_hash := p_output_hash; v_row.actual_cost := p_actual_cost;
      ELSE RAISE EXCEPTION 'budget_conflict'; END IF;
    END IF;
  END IF;
  UPDATE app.observed_operation_receipts SET state=v_row.state,token_hash=v_row.token_hash,
    output_hash=v_row.output_hash,actual_cost=v_row.actual_cost,updated_at=v_time
    WHERE scope_key=v_key AND operation_id=v_id;
  RETURN jsonb_build_object('claimed',v_claimed,'receipt',jsonb_build_object(
    'currency',v_row.currency,'request',v_row.request,'fingerprint',v_row.fingerprint,'state',v_row.state,
    'day',to_char(v_row.day,'YYYY-MM-DD'),
    'createdAt',to_char(v_row.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'updatedAt',to_char(v_time AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'outputHash',v_row.output_hash,'actualCostMicrounits',v_row.actual_cost));
END;
$$;
REVOKE ALL ON FUNCTION app.mutate_observed_operation_budget(text,text,text,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.mutate_observed_operation_budget(text,text,text,text,bigint) TO app_runtime,app_worker;



CREATE FUNCTION app.invalidate_deleted_observed_hosted_content()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, app SET row_security = off AS $$
DECLARE tenant_id uuid;
BEGIN
  IF TG_TABLE_NAME='condominiums' THEN tenant_id := OLD.id;
  ELSE tenant_id := OLD.condominium_id;
  END IF;
  -- Same serialization order as dispatch. Late finalization cannot resurrect an invalidated result.
  PERFORM singleton FROM app.observed_hosted_call_control WHERE singleton FOR UPDATE;
  UPDATE app.observed_hosted_call_records SET record =
    (record - 'resultJson' - 'resultSha256') || jsonb_build_object(
      'invalidatedFrom',record->>'status','status','invalidated',
      'commitment',CASE WHEN record->>'status'='cancelled' THEN 0 ELSE (record->>'commitment')::bigint END)
  WHERE condominium_id=tenant_id AND record->>'status'<>'invalidated'
    AND (TG_TABLE_NAME='condominiums' OR record->'documentVersionIds' ? OLD.id::text);
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION app.invalidate_deleted_observed_hosted_content() FROM PUBLIC;
CREATE TRIGGER invalidate_observed_hosted_content_before_condominium_delete BEFORE DELETE ON app.condominiums
FOR EACH ROW EXECUTE FUNCTION app.invalidate_deleted_observed_hosted_content();
CREATE TRIGGER invalidate_observed_hosted_content_before_version_delete BEFORE DELETE ON app.document_versions
FOR EACH ROW EXECUTE FUNCTION app.invalidate_deleted_observed_hosted_content();


COMMIT;
