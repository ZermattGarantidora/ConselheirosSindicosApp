-- Spec 088 / ADR 0063. PREPARED ONLY; do not apply automatically.
-- No policy, user, access code, binding or positive configuration is inserted here.
BEGIN;
DO $$ BEGIN
  IF to_regprocedure('app.observed_execution_binding_matches(text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'real_pilot_requires_053';
  END IF;
END; $$;
CREATE TABLE app.real_pilot_capabilities (
  consumption_revision text PRIMARY KEY REFERENCES app.observed_execution_bindings(consumption_revision),
  revision text NOT NULL UNIQUE CHECK(revision ~ '^[a-f0-9]{64}$'),
  capabilities jsonb NOT NULL CHECK((jsonb_typeof(capabilities)='object'
    AND octet_length(capabilities::text)<=32768 AND capabilities->>'version'='1'
    AND capabilities->>'revision'=revision
    AND capabilities->>'consumptionPolicyRevision'=consumption_revision
    AND jsonb_array_length(capabilities->'allowedUserIds')=2) IS TRUE)
);
ALTER TABLE app.real_pilot_capabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.real_pilot_capabilities FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.real_pilot_capabilities FROM PUBLIC,app_runtime,app_worker,app_ai_executor,app_observed_ai_executor;
CREATE TRIGGER real_pilot_capabilities_immutable BEFORE UPDATE OR DELETE ON app.real_pilot_capabilities
  FOR EACH ROW EXECUTE FUNCTION app.refuse_observed_execution_binding_change();
CREATE TRIGGER real_pilot_capabilities_no_truncate BEFORE TRUNCATE ON app.real_pilot_capabilities
  FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_observed_execution_binding_change();

CREATE FUNCTION app.real_pilot_capabilities_match(p_binding text,p_execution text,p_consumption text,p_capabilities text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,app SET row_security=off AS $$
  SELECT COALESCE(app.observed_execution_binding_matches(p_binding,p_execution,p_consumption)
    AND (SELECT r.capabilities=p_capabilities::jsonb
      AND r.capabilities->>'executionPolicyRevision'=p_binding::jsonb->>'executionPolicyRevision'
      AND r.capabilities->>'consumptionPolicyRevision'=p_consumption::jsonb->>'revision'
      AND r.capabilities->>'dataPolicyRevision'=p_consumption::jsonb->>'dataPolicyRevision'
      AND r.capabilities->>'startsAt'=p_consumption::jsonb->>'startsAt'
      AND r.capabilities->>'expiresAt'=p_consumption::jsonb->>'expiresAt'
      AND r.capabilities->'allowedUserIds'=p_consumption::jsonb->'allowedUserIds'
      AND jsonb_array_length(r.capabilities->'allowedUserIds')=2
      AND jsonb_array_length(r.capabilities->'supportRecipientIds') BETWEEN 1 AND 20
      AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(r.capabilities->'allowedUserIds') participant(id)
        WHERE NOT EXISTS(SELECT 1 FROM app.users u WHERE u.id::text=participant.id AND u.status='active'))
      AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(r.capabilities->'supportRecipientIds') recipient(id)
        WHERE (r.capabilities->'allowedUserIds') ? recipient.id
          OR NOT EXISTS(SELECT 1 FROM app.users u WHERE u.id::text=recipient.id AND u.status='active'))
      AND (SELECT c.relrowsecurity AND c.relforcerowsecurity
        AND NOT has_table_privilege('app_runtime',c.oid,'SELECT,INSERT,UPDATE,DELETE')
        AND NOT has_table_privilege('app_worker',c.oid,'SELECT,INSERT,UPDATE,DELETE')
        FROM pg_class c WHERE c.oid='app.real_pilot_capabilities'::regclass)
      FROM app.real_pilot_capabilities r WHERE r.consumption_revision=p_consumption::jsonb->>'revision'),false);
$$;
REVOKE ALL ON FUNCTION app.real_pilot_capabilities_match(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.real_pilot_capabilities_match(text,text,text,text) TO app_runtime,app_worker;

CREATE FUNCTION app.real_pilot_request_is_current(p_binding text,p_execution text,p_consumption text,p_capabilities text,p_request text,p_context text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,app SET row_security=off AS $$
  SELECT COALESCE(app.real_pilot_capabilities_match(p_binding,p_execution,p_consumption,p_capabilities)
    AND p_request::jsonb->>'policyRevision'=p_consumption::jsonb->>'revision'
    AND p_request::jsonb->'scope'->>'kind'='tenant'
    AND p_request::jsonb->'scope'->>'userId'=app.current_user_id()::text
    AND p_request::jsonb->'scope'->>'condominiumId'=app.current_condominium_id()::text
    AND (p_capabilities::jsonb->'allowedUserIds') ? app.current_user_id()::text
    AND EXISTS(SELECT 1 FROM app.memberships m
      JOIN app.users u ON u.id=m.user_id JOIN app.condominiums c ON c.id=m.condominium_id
      WHERE m.user_id=app.current_user_id() AND m.condominium_id=app.current_condominium_id()
        AND u.status='active' AND c.status='active' AND m.status='active' AND m.role_key='manager'
        AND m.valid_from<=clock_timestamp() AND (m.valid_until IS NULL OR m.valid_until>clock_timestamp())
        AND m.revision=p_request::jsonb->'scope'->>'membershipRevision')
    AND (
      (p_context::jsonb->>'kind'='authoring' AND p_request::jsonb->>'kind' IN ('document_write','document_review')
        AND p_request::jsonb->>'maximumCostMicrounits'=p_capabilities::jsonb->'authoring'->>
          (CASE WHEN p_request::jsonb->>'kind'='document_write' THEN 'writeMaximumCostMicrounits' ELSE 'reviewMaximumCostMicrounits' END)
        AND p_context::jsonb->>'sourceHash' ~ '^[a-f0-9]{64}$'
        AND EXISTS(SELECT 1 FROM app.chats ch WHERE ch.condominium_id=app.current_condominium_id()
          AND ch.id::text=p_context::jsonb->>'chatId' AND ch.owner_user_id=app.current_user_id() AND ch.hidden_at IS NULL)
        AND jsonb_typeof(p_context::jsonb->'documentVersionIds')='array'
        AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_context::jsonb->'documentVersionIds') src(id)
          WHERE NOT EXISTS(SELECT 1 FROM app.document_versions dv
            JOIN app.documents d ON d.condominium_id=dv.condominium_id AND d.id=dv.document_id
            JOIN app.document_version_states s ON s.condominium_id=dv.condominium_id AND s.document_version_id=dv.id
            WHERE dv.condominium_id=app.current_condominium_id() AND dv.id::text=src.id AND d.status='active'
              AND s.processing_status='ready' AND s.validity_status='confirmed')))
      OR
      (p_context::jsonb->>'kind'='document' AND p_request::jsonb->>'kind' IN ('pdf_ocr','photo_ocr')
        AND p_request::jsonb->>'maximumCostMicrounits'=p_capabilities::jsonb->'ocr'->>'maximumCostMicrounits'
        AND EXISTS(SELECT 1 FROM app.processing_jobs j
          JOIN app.document_versions dv ON dv.condominium_id=j.condominium_id AND dv.id=j.document_version_id
          JOIN app.documents d ON d.condominium_id=dv.condominium_id AND d.id=dv.document_id
          JOIN app.storage_objects so ON so.condominium_id=dv.condominium_id AND so.id=dv.storage_object_id
          JOIN app.document_original_contents original ON original.condominium_id=dv.condominium_id AND original.storage_object_id=dv.storage_object_id
          JOIN app.document_version_states s ON s.condominium_id=dv.condominium_id AND s.document_version_id=dv.id
          WHERE j.condominium_id=app.current_condominium_id() AND j.id::text=p_context::jsonb->>'jobId'
            AND j.attempt_count::text=p_context::jsonb->>'attemptCount' AND j.status='processing' AND j.lease_expires_at>clock_timestamp()
            AND dv.id::text=p_context::jsonb->>'documentVersionId' AND dv.uploaded_by_user_id=app.current_user_id()
            AND d.status='active' AND s.processing_status='processing' AND s.current_processing_job_id=j.id
            AND dv.content_sha256=p_context::jsonb->>'contentSha256' AND dv.content_sha256=so.content_sha256
            AND dv.media_type=p_context::jsonb->>'mediaType' AND dv.media_type=so.media_type
            AND dv.media_type=CASE WHEN p_request::jsonb->>'kind'='pdf_ocr' THEN 'application/pdf' ELSE dv.media_type END
            AND (p_request::jsonb->>'kind'<>'photo_ocr' OR dv.media_type IN ('image/jpeg','image/png'))
            AND dv.size_bytes::text=p_context::jsonb->>'sizeBytes' AND dv.size_bytes=so.size_bytes
            AND octet_length(original.content)=dv.size_bytes
            AND dv.size_bytes<=(p_capabilities::jsonb->'ocr'->>'maximumInputBytes')::bigint))
    ),false);
$$;
REVOKE ALL ON FUNCTION app.real_pilot_request_is_current(text,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.real_pilot_request_is_current(text,text,text,text,text,text) TO app_runtime,app_worker;
COMMIT;
