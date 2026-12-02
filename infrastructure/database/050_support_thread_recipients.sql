BEGIN;

-- Aborta integralmente se houver atendimentos legados duplicados. Não perde histórico.
ALTER TABLE app.support_threads
  DROP CONSTRAINT support_threads_participant_id_condominium_id_recipient_id_key,
  ADD CONSTRAINT support_thread_participant_condominium_key UNIQUE(participant_id,condominium_id);

-- Excluir um operador não exclui o atendimento da equipe nem respostas já confirmadas.
ALTER TABLE app.support_threads ALTER COLUMN recipient_id DROP NOT NULL,
  DROP CONSTRAINT support_threads_recipient_id_fkey,
  ADD CONSTRAINT support_threads_recipient_id_fkey FOREIGN KEY(recipient_id) REFERENCES app.users(id) ON DELETE SET NULL;
ALTER TABLE app.support_messages ALTER COLUMN sender_id DROP NOT NULL,
  DROP CONSTRAINT support_messages_sender_id_fkey,
  ADD CONSTRAINT support_messages_sender_id_fkey FOREIGN KEY(sender_id) REFERENCES app.users(id) ON DELETE SET NULL;

CREATE TABLE app.support_thread_recipients (
  thread_id uuid NOT NULL REFERENCES app.support_threads(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  PRIMARY KEY(thread_id,recipient_user_id)
);
CREATE INDEX support_thread_recipients_inbox ON app.support_thread_recipients(recipient_user_id,thread_id);
ALTER TABLE app.support_thread_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.support_thread_recipients FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.support_thread_recipients FROM PUBLIC,app_worker;
GRANT SELECT,INSERT ON app.support_thread_recipients TO app_runtime;
CREATE POLICY support_recipient_read ON app.support_thread_recipients FOR SELECT TO app_runtime
  USING(recipient_user_id=app.current_user_id());
CREATE POLICY support_recipient_insert ON app.support_thread_recipients FOR INSERT TO app_runtime
  WITH CHECK(EXISTS(SELECT 1 FROM app.support_threads t WHERE t.id=thread_id
    AND t.participant_id=app.current_user_id() AND t.condominium_id=app.current_condominium_id())
    AND NOT EXISTS(SELECT 1 FROM app.support_messages m WHERE m.thread_id=support_thread_recipients.thread_id));

-- A migração conserva somente o destinatário histórico. Ampliação exige decisão operacional.
INSERT INTO app.support_thread_recipients(thread_id,recipient_user_id)
  SELECT id,recipient_id FROM app.support_threads;

DROP POLICY support_thread_read ON app.support_threads;
CREATE POLICY support_thread_read ON app.support_threads FOR SELECT TO app_runtime USING(
  app.support_membership_active(participant_id,condominium_id) AND (
    (participant_id=app.current_user_id() AND condominium_id=app.current_condominium_id()) OR
    EXISTS(SELECT 1 FROM app.support_thread_recipients r
      WHERE r.thread_id=id AND r.recipient_user_id=app.current_user_id())
  )
);
DROP POLICY support_message_insert ON app.support_messages;
CREATE POLICY support_message_insert ON app.support_messages FOR INSERT TO app_runtime WITH CHECK(
  sender_id=app.current_user_id() AND EXISTS(SELECT 1 FROM app.support_threads t WHERE t.id=thread_id AND (
    (sender='participant' AND t.participant_id=app.current_user_id()
      AND t.condominium_id=app.current_condominium_id() AND app.has_active_membership()) OR
    (sender='support' AND t.participant_id<>app.current_user_id() AND EXISTS(
      SELECT 1 FROM app.support_thread_recipients r WHERE r.thread_id=t.id AND r.recipient_user_id=app.current_user_id()
    ))
  ))
);
COMMIT;
