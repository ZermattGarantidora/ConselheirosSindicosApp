-- Apenas o PostgreSQL novo e fictício do workflow large-originals-postgres.
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'alvitra_large_synthetic_ci'
    OR current_setting('alvitra.synthetic_confirmation', true) IS DISTINCT FROM 'synthetic-ci-only'
    OR NOT EXISTS (SELECT 1 FROM public.large_original_test_guard WHERE synthetic) THEN
    RAISE EXCEPTION 'Destino sintético dedicado não confirmado.';
  END IF;
END $$;

INSERT INTO app.users (id, auth_subject, status) VALUES
 ('33333333-3333-4333-8333-333333333333', 'member-large-fiction-a', 'active'),
 ('66666666-6666-4666-8666-666666666666', 'member-large-fiction-b', 'active');
INSERT INTO app.condominiums (id, display_name, status) VALUES
 ('11111111-1111-4111-8111-111111111111', 'Condomínio fictício A', 'active'),
 ('22222222-2222-4222-8222-222222222222', 'Condomínio fictício B', 'active');
INSERT INTO app.memberships (condominium_id, id, user_id, role_key, status, valid_from, revision) VALUES
 ('11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777', '33333333-3333-4333-8333-333333333333', 'manager', 'active', now() - interval '1 day', 'synthetic-only');

DO $$
DECLARE
  v_content bytea := convert_to('%PDF-' || repeat('x', 26214401 - 5), 'UTF8');
BEGIN
  IF (SELECT admission_mode FROM app.large_original_policy WHERE singleton) <> 'exact_original' THEN
    RAISE EXCEPTION 'Modo inicial mudou.';
  END IF;
  UPDATE app.large_original_policy SET enabled = true, approval_reference = 'synthetic-only';
  SET LOCAL ROLE app_runtime;
  PERFORM set_config('app.user_id', '33333333-3333-4333-8333-333333333333', true);
  PERFORM set_config('app.condominium_id', '11111111-1111-4111-8111-111111111111', true);
  BEGIN
    INSERT INTO app.document_original_contents (condominium_id, storage_object_id, content, created_by_user_id)
      VALUES (app.current_condominium_id(), '44444444-4444-4444-8444-444444444444', v_content, app.current_user_id());
    RAISE EXCEPTION 'Modo exato admitiu hash desconhecido.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RESET ROLE;
  UPDATE app.large_original_policy SET admission_mode = 'authorized_member';
  INSERT INTO app.storage_objects (condominium_id, id, object_kind, storage_key, content_sha256, size_bytes, media_type, created_by_user_id)
    VALUES ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'document_original',
      'synthetic-only/member-large', encode(sha256(v_content), 'hex'), octet_length(v_content), 'application/pdf', '33333333-3333-4333-8333-333333333333');
  SET LOCAL ROLE app_runtime;
  INSERT INTO app.document_original_contents (condominium_id, storage_object_id, content, created_by_user_id)
    VALUES (app.current_condominium_id(), '44444444-4444-4444-8444-444444444444', v_content, app.current_user_id());
  BEGIN
    UPDATE app.large_original_policy SET admission_mode = 'exact_original';
    RAISE EXCEPTION 'Runtime administrou política.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('app.user_id', '66666666-6666-4666-8666-666666666666', true);
  PERFORM set_config('app.condominium_id', '22222222-2222-4222-8222-222222222222', true);
  IF EXISTS (SELECT 1 FROM app.document_original_contents) THEN
    RAISE EXCEPTION 'Vazamento de original.';
  END IF;
  BEGIN
    INSERT INTO app.document_original_contents (condominium_id, storage_object_id, content, created_by_user_id)
      VALUES (app.current_condominium_id(), '99999999-9999-4999-8999-999999999999', v_content, app.current_user_id());
    RAISE EXCEPTION 'Sem membership houve gravação.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  UPDATE app.large_original_policy SET enabled = false;
  SET LOCAL ROLE app_runtime;
  PERFORM set_config('app.user_id', '33333333-3333-4333-8333-333333333333', true);
  PERFORM set_config('app.condominium_id', '11111111-1111-4111-8111-111111111111', true);
  IF NOT EXISTS (SELECT 1 FROM app.document_original_contents WHERE content = v_content) THEN
    RAISE EXCEPTION 'Original ficou ilegível ao desabilitar.';
  END IF;
  BEGIN
    INSERT INTO app.document_original_contents (condominium_id, storage_object_id, content, created_by_user_id)
      VALUES (app.current_condominium_id(), '99999999-9999-4999-8999-999999999999', v_content, app.current_user_id());
    RAISE EXCEPTION 'Política desabilitada admitiu novo grande.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RESET ROLE;
  RAISE NOTICE 'member_large_originals_passed';
END $$;
ROLLBACK;
