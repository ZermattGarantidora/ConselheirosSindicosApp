-- Fixture PUBLICA, somente hashes a/b/c e banco efemero marcado do gate.
-- Espelha apenas o compare-and-set da proposta privada; nao e migration ou plano operacional.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '10s';
DO $renewal$
DECLARE
  current_policy app.operation_budget_policy%ROWTYPE;
BEGIN
  SELECT * INTO STRICT current_policy
    FROM app.operation_budget_policy WHERE singleton = true FOR UPDATE;
  IF current_policy.revision <> repeat('a',64)
    OR current_policy.enabled IS DISTINCT FROM true
    OR current_policy.currency <> 'BRL'
    OR current_policy.global_daily_cost <> 100000000 THEN
    RAISE EXCEPTION 'synthetic_window_revision_guard_failed';
  END IF;
  UPDATE app.operation_budget_policy
    SET revision = repeat('b',64)
    WHERE singleton = true;
END;
$renewal$;
COMMIT;
