-- Fixture PUBLICA, somente hashes a/b/c e banco efemero marcado do gate.
-- Espelha apenas o compare-and-set da proposta privada; nao e migration ou plano operacional.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '10s';
DO $renewal$
DECLARE
  prior_policy app.operation_budget_policy%ROWTYPE;
  renewed_policy app.operation_budget_policy%ROWTYPE;
BEGIN
  IF current_database() <> 'postgres' THEN
    RAISE EXCEPTION 'synthetic_renewal_database_guard_failed';
  END IF;
  SELECT * INTO STRICT prior_policy
    FROM app.operation_budget_policy WHERE singleton = true FOR UPDATE;
  IF prior_policy.revision <> repeat('a',64)
    OR prior_policy.enabled IS DISTINCT FROM true
    OR prior_policy.currency <> 'BRL'
    OR prior_policy.global_daily_cost <> 100000000
    OR prior_policy.scope_daily_cost <> 100000000
    OR prior_policy.scope_daily_operations <> 1000
    OR prior_policy.global_daily_operations <> 1000
    OR prior_policy.scope_concurrent <> 1
    OR prior_policy.global_concurrent <> 2 THEN
    RAISE EXCEPTION 'synthetic_renewal_policy_guard_failed';
  END IF;
  UPDATE app.operation_budget_policy
    SET revision = repeat('b',64)
    WHERE singleton = true AND revision = prior_policy.revision
    RETURNING * INTO STRICT renewed_policy;
  IF (to_jsonb(prior_policy) - 'revision') IS DISTINCT FROM
     (to_jsonb(renewed_policy) - 'revision') THEN
    RAISE EXCEPTION 'synthetic_renewal_unexpected_policy_change';
  END IF;
END;
$renewal$;
COMMIT;
