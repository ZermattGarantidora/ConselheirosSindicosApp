BEGIN;
CREATE TABLE app.feedback_positive_recipients (
  feedback_id uuid REFERENCES app.message_feedback(id) ON DELETE CASCADE,
  recipient_user_id uuid REFERENCES app.users(id) ON DELETE CASCADE,
  PRIMARY KEY(feedback_id,recipient_user_id)
);
ALTER TABLE app.feedback_positive_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.feedback_positive_recipients FORCE ROW LEVEL SECURITY;
GRANT INSERT ON app.feedback_positive_recipients TO app_runtime;
CREATE POLICY feedback_positive_owner ON app.feedback_positive_recipients FOR INSERT TO app_runtime
  WITH CHECK (EXISTS (SELECT 1 FROM app.message_feedback f WHERE f.id=feedback_id
    AND f.user_id=app.current_user_id() AND f.classification='correct'));

-- Somente totais. O destinatário vem da sessão. Nenhum parâmetro seleciona outra conta.
CREATE FUNCTION app.feedback_rating_summary() RETURNS TABLE(correct integer,incomplete integer,incorrect integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,app SET row_security=off AS $$
  WITH latest AS (
    SELECT DISTINCT ON (user_id,entry_id,message_id) id,classification,recipient_user_id
    FROM app.message_feedback ORDER BY user_id,entry_id,message_id,sequence DESC
  )
  SELECT count(*) FILTER (WHERE classification='correct')::integer,
         count(*) FILTER (WHERE classification='incomplete')::integer,
         count(*) FILTER (WHERE classification='incorrect')::integer
  FROM latest f WHERE f.recipient_user_id=app.current_user_id()
     OR EXISTS (SELECT 1 FROM app.message_feedback_recipients r WHERE r.feedback_id=f.id AND r.recipient_user_id=app.current_user_id())
     OR EXISTS (SELECT 1 FROM app.feedback_positive_recipients r WHERE r.feedback_id=f.id AND r.recipient_user_id=app.current_user_id());
$$;
REVOKE ALL ON FUNCTION app.feedback_rating_summary() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.feedback_rating_summary() TO app_runtime;
COMMIT;
