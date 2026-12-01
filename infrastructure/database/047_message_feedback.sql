BEGIN;

-- Avaliações do journal: o vínculo estável não copia conteúdo nem concede leitura de acervo.
CREATE TABLE app.message_feedback (
  id uuid PRIMARY KEY,
  sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  entry_id uuid NOT NULL REFERENCES app.conversation_entries(id) ON DELETE CASCADE,
  message_id text NOT NULL CHECK (length(message_id) BETWEEN 1 AND 200),
  user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  recipient_user_id uuid REFERENCES app.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  input_hash text NOT NULL CHECK (input_hash ~ '^[a-f0-9]{64}$'),
  classification text NOT NULL CHECK (classification IN ('correct','incomplete','incorrect')),
  comment text,
  created_at timestamptz(3) NOT NULL,
  UNIQUE (user_id,request_id),
  CHECK ((classification='correct' AND comment IS NULL AND recipient_user_id IS NULL)
    OR (classification IN ('incomplete','incorrect') AND recipient_user_id IS NOT NULL
      AND comment IS NOT NULL AND length(btrim(comment)) BETWEEN 1 AND 500))
);
CREATE INDEX message_feedback_latest ON app.message_feedback(user_id,entry_id,message_id,sequence DESC);
CREATE INDEX message_feedback_inbox ON app.message_feedback(recipient_user_id,created_at DESC,id DESC)
  WHERE recipient_user_id IS NOT NULL;
ALTER TABLE app.message_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.message_feedback FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON app.message_feedback TO app_runtime;
GRANT USAGE ON SEQUENCE app.message_feedback_sequence_seq TO app_runtime;
CREATE POLICY message_feedback_read ON app.message_feedback FOR SELECT TO app_runtime
  USING (recipient_user_id=app.current_user_id() OR
    (user_id=app.current_user_id() AND EXISTS (SELECT 1 FROM app.conversation_entries e
      WHERE e.id=entry_id AND e.owner_user_id=app.current_user_id())));
CREATE POLICY message_feedback_insert ON app.message_feedback FOR INSERT TO app_runtime
  WITH CHECK (user_id=app.current_user_id() AND EXISTS (
    SELECT 1 FROM app.conversation_entries e WHERE e.id=entry_id AND e.owner_user_id=app.current_user_id()
      AND (e.condominium_id IS NULL OR EXISTS (SELECT 1 FROM app.chats c
        WHERE c.condominium_id=e.condominium_id AND c.owner_user_id=e.owner_user_id
          AND c.id=e.chat_id AND c.hidden_at IS NULL))
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(e.messages) m
        WHERE m->>'id'=message_id AND m->>'role'='assistant')
  ));
-- Exclusão segue a entrada original e a conta. Sem UPDATE, DELETE ou permissões adicionais.
COMMIT;
