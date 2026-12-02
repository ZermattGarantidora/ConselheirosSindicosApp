BEGIN;

-- O destinatário singular permanece como compatibilidade, sem apagar o recibo da equipe.
ALTER TABLE app.message_feedback DROP CONSTRAINT message_feedback_recipient_user_id_fkey,
  ADD CONSTRAINT message_feedback_recipient_user_id_fkey FOREIGN KEY(recipient_user_id) REFERENCES app.users(id) ON DELETE SET NULL,
  DROP CONSTRAINT message_feedback_check,
  ADD CONSTRAINT message_feedback_payload_check CHECK (
    (classification='correct' AND comment IS NULL AND recipient_user_id IS NULL) OR
    (classification IN ('incomplete','incorrect') AND comment IS NOT NULL AND length(btrim(comment)) BETWEEN 1 AND 500)
  );

-- Um recibo e vários destinatários explícitos; não duplica o comentário.
CREATE TABLE app.message_feedback_recipients (
  feedback_id uuid NOT NULL REFERENCES app.message_feedback(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  PRIMARY KEY (feedback_id,recipient_user_id)
);
CREATE INDEX message_feedback_recipients_inbox
  ON app.message_feedback_recipients(recipient_user_id,feedback_id);
ALTER TABLE app.message_feedback_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.message_feedback_recipients FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.message_feedback_recipients FROM PUBLIC,app_worker;
GRANT SELECT,INSERT ON app.message_feedback_recipients TO app_runtime;

-- A leitura do vínculo não consulta o recibo: evita recursão nas políticas.
CREATE POLICY message_feedback_recipients_read ON app.message_feedback_recipients
  FOR SELECT TO app_runtime USING (recipient_user_id=app.current_user_id());
CREATE POLICY message_feedback_recipients_insert ON app.message_feedback_recipients
  FOR INSERT TO app_runtime WITH CHECK (EXISTS (
    SELECT 1 FROM app.message_feedback f
    WHERE f.id=feedback_id AND f.user_id=app.current_user_id()
      AND f.classification IN ('incomplete','incorrect')
  ));

-- Conserva destinatários históricos; não distribui acervo a novas contas.
INSERT INTO app.message_feedback_recipients(feedback_id,recipient_user_id)
  SELECT id,recipient_user_id FROM app.message_feedback WHERE recipient_user_id IS NOT NULL;

DROP POLICY message_feedback_read ON app.message_feedback;
CREATE POLICY message_feedback_read ON app.message_feedback FOR SELECT TO app_runtime
  USING (recipient_user_id=app.current_user_id()
    OR EXISTS (SELECT 1 FROM app.message_feedback_recipients r
      WHERE r.feedback_id=id AND r.recipient_user_id=app.current_user_id())
    OR (user_id=app.current_user_id() AND EXISTS (SELECT 1 FROM app.conversation_entries e
      WHERE e.id=entry_id AND e.owner_user_id=app.current_user_id())));
COMMIT;
