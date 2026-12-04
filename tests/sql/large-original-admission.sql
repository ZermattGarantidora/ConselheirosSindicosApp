-- Somente os serviços efêmeros dos gates explícitos 051/combinado: sem URL/credencial remota.
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'alvitra_large_synthetic_ci'
    OR current_setting('alvitra.synthetic_confirmation', true) IS DISTINCT FROM 'synthetic-ci-only'
    OR NOT EXISTS (SELECT 1 FROM public.large_original_test_guard WHERE synthetic) THEN
    RAISE EXCEPTION 'Destino sintético dedicado não confirmado.';
  END IF;
END $$;

INSERT INTO app.users (id, auth_subject, status) VALUES
 ('33333333-3333-4333-8333-333333333333', 'large-original-fixture-a', 'active'),
 ('66666666-6666-4666-8666-666666666666', 'large-original-fixture-b', 'active');
INSERT INTO app.condominiums (id, display_name, status) VALUES
 ('11111111-1111-4111-8111-111111111111', 'Condomínio fictício A', 'active'),
 ('22222222-2222-4222-8222-222222222222', 'Condomínio fictício B', 'active');
INSERT INTO app.memberships (condominium_id, id, user_id, role_key, status, valid_from, revision) VALUES
 ('11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777', '33333333-3333-4333-8333-333333333333', 'manager', 'active', now() - interval '1 day', 'synthetic-only'),
 ('22222222-2222-4222-8222-222222222222', '88888888-8888-4888-8888-888888888888', '66666666-6666-4666-8666-666666666666', 'manager', 'active', now() - interval '1 day', 'synthetic-only');

DO $$
DECLARE
  v_content bytea := convert_to('%PDF-' || repeat('x', 26214401 - 5), 'UTF8');
  v_hash text;
BEGIN
  v_hash := encode(sha256(v_content), 'hex');
  IF (SELECT enabled FROM app.large_original_policy WHERE singleton) THEN
    RAISE EXCEPTION 'Política não iniciou desabilitada.';
  END IF;
  SET LOCAL ROLE app_runtime;
  PERFORM set_config('app.user_id', '33333333-3333-4333-8333-333333333333', true);
  PERFORM set_config('app.condominium_id', '11111111-1111-4111-8111-111111111111', true);
  INSERT INTO app.document_original_contents (condominium_id, storage_object_id, content, created_by_user_id)
    VALUES (app.current_condominium_id(), '55555555-5555-4555-8555-555555555555', convert_to('%PDF-small-fiction', 'UTF8'), app.current_user_id());
  BEGIN
    INSERT INTO app.document_original_contents (condominium_id, storage_object_id, content, created_by_user_id)
      VALUES (app.current_condominium_id(), '44444444-4444-4444-8444-444444444444', v_content, app.current_user_id());
    RAISE EXCEPTION 'Grande admitido sem política.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE app.large_original_policy SET enabled = true;
    RAISE EXCEPTION 'Runtime alterou política.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  BEGIN
    UPDATE app.large_original_policy SET enabled = true, approval_reference = NULL;
    RAISE EXCEPTION 'Política positiva sem referência.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  UPDATE app.large_original_policy SET enabled = true, approval_reference = 'synthetic-ci-only';
  INSERT INTO app.large_original_authorizations VALUES (
    '11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', v_hash,
    octet_length(v_content), clock_timestamp() - interval '1 minute', clock_timestamp() + interval '10 minutes', 'synthetic-ci-only'
  );
  INSERT INTO app.storage_objects (condominium_id, id, object_kind, storage_key, content_sha256, size_bytes, media_type, created_by_user_id)
    VALUES ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'document_original',
      'synthetic-only/large', v_hash, octet_length(v_content), 'application/pdf', '33333333-3333-4333-8333-333333333333');
  SET LOCAL ROLE app_runtime;
  BEGIN
    INSERT INTO app.document_original_contents (condominium_id, storage_object_id, content, created_by_user_id)
      VALUES (app.current_condominium_id(), '99999999-9999-4999-8999-999999999999', set_byte(v_content, 100, 10), app.current_user_id());
    RAISE EXCEPTION 'Hash divergente admitido.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO app.document_original_contents (condominium_id, storage_object_id, content, created_by_user_id)
    VALUES (app.current_condominium_id(), '44444444-4444-4444-8444-444444444444', v_content, app.current_user_id());
  PERFORM set_config('app.user_id', '66666666-6666-4666-8666-666666666666', true);
  PERFORM set_config('app.condominium_id', '22222222-2222-4222-8222-222222222222', true);
  IF EXISTS (SELECT 1 FROM app.large_original_authorizations) OR EXISTS (SELECT 1 FROM app.document_original_contents) THEN
    RAISE EXCEPTION 'Vazamento entre condomínios.';
  END IF;
  BEGIN
    INSERT INTO app.document_original_contents (condominium_id, storage_object_id, content, created_by_user_id)
      VALUES (app.current_condominium_id(), '99999999-9999-4999-8999-999999999999', v_content, app.current_user_id());
    RAISE EXCEPTION 'Outro remetente admitido.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RESET ROLE;
  UPDATE app.large_original_authorizations SET valid_until = clock_timestamp() - interval '1 second';
  SET LOCAL ROLE app_runtime;
  PERFORM set_config('app.user_id', '33333333-3333-4333-8333-333333333333', true);
  PERFORM set_config('app.condominium_id', '11111111-1111-4111-8111-111111111111', true);
  BEGIN
    INSERT INTO app.document_original_contents (condominium_id, storage_object_id, content, created_by_user_id)
      VALUES (app.current_condominium_id(), '99999999-9999-4999-8999-999999999999', v_content, app.current_user_id());
    RAISE EXCEPTION 'Autorização vencida admitida.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RESET ROLE;
  UPDATE app.large_original_policy SET enabled = false;
  SET LOCAL ROLE app_runtime;
  IF NOT EXISTS (SELECT 1 FROM app.document_original_contents
    WHERE storage_object_id = '44444444-4444-4444-8444-444444444444'
      AND encode(sha256(content), 'hex') = v_hash) THEN
    RAISE EXCEPTION 'Rollback tornou original grande ilegível.';
  END IF;
  RESET ROLE;
  RAISE NOTICE 'controlled_large_originals_passed';
END $$;
ROLLBACK;
