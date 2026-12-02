BEGIN;

CREATE TABLE app.support_threads (
  id uuid PRIMARY KEY,
  participant_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  condominium_id uuid NOT NULL REFERENCES app.condominiums(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  created_at timestamptz(3) NOT NULL,
  UNIQUE (participant_id, condominium_id, recipient_id)
);
CREATE TABLE app.support_messages (
  id uuid PRIMARY KEY,
  thread_id uuid NOT NULL REFERENCES app.support_threads(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  sender text NOT NULL CHECK (sender IN ('participant','support')),
  request_id uuid NOT NULL,
  input_hash text NOT NULL CHECK (input_hash ~ '^[a-f0-9]{64}$'),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz(3) NOT NULL,
  UNIQUE (sender_id, request_id)
);
CREATE INDEX support_inbox ON app.support_threads(recipient_id,created_at DESC,id DESC);
CREATE INDEX support_history ON app.support_messages(thread_id,created_at,id);

-- Checks the participant's current membership even when the operator is not a tenant member.
-- This permits only explicit support text, never documentary data or tenant impersonation.
CREATE FUNCTION app.support_membership_active(p_user_id uuid, p_condominium_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, app SET row_security = off AS $$
  SELECT EXISTS (
    SELECT 1 FROM app.memberships m JOIN app.condominiums c ON c.id=m.condominium_id
      JOIN app.users u ON u.id=m.user_id
    WHERE m.user_id=p_user_id AND m.condominium_id=p_condominium_id
      AND m.status='active' AND c.status='active' AND u.status='active' AND m.valid_from<=statement_timestamp()
      AND (m.valid_until IS NULL OR m.valid_until>statement_timestamp())
  );
$$;
REVOKE ALL ON FUNCTION app.support_membership_active(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.support_membership_active(uuid,uuid) TO app_runtime;

ALTER TABLE app.support_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.support_threads FORCE ROW LEVEL SECURITY;
ALTER TABLE app.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.support_messages FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.support_threads, app.support_messages FROM PUBLIC, app_worker;
GRANT SELECT,INSERT ON app.support_threads, app.support_messages TO app_runtime;
CREATE POLICY support_thread_read ON app.support_threads FOR SELECT TO app_runtime USING (
  app.support_membership_active(participant_id,condominium_id) AND (
    recipient_id=app.current_user_id() OR
    (participant_id=app.current_user_id() AND condominium_id=app.current_condominium_id())
  )
);
CREATE POLICY support_thread_insert ON app.support_threads FOR INSERT TO app_runtime WITH CHECK (
  participant_id=app.current_user_id() AND condominium_id=app.current_condominium_id()
  AND app.has_active_membership() AND app.support_membership_active(participant_id,condominium_id)
);
CREATE POLICY support_message_read ON app.support_messages FOR SELECT TO app_runtime USING (
  EXISTS (SELECT 1 FROM app.support_threads t WHERE t.id=thread_id)
);
CREATE POLICY support_message_insert ON app.support_messages FOR INSERT TO app_runtime WITH CHECK (
  sender_id=app.current_user_id() AND EXISTS (
    SELECT 1 FROM app.support_threads t WHERE t.id=thread_id AND (
      (sender='participant' AND t.participant_id=app.current_user_id()
        AND t.condominium_id=app.current_condominium_id() AND app.has_active_membership()) OR
      (sender='support' AND t.recipient_id=app.current_user_id()
        AND t.participant_id<>app.current_user_id())
    )
  )
);
COMMIT;
