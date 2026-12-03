-- Stage 52.7 — push notification tokens of the store app (FCM registration tokens).
-- One row per device token. user_id cascades on account deletion; session_id cascades
-- when the session row goes and is used by logout to drop that device's tokens.
-- A token moves to whoever registered it last (a shared phone, a new sign-in).
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS push_tokens (
  token        text PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id   uuid REFERENCES sessions(id) ON DELETE CASCADE,
  platform     text NOT NULL DEFAULT 'android',
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS push_tokens_user_idx ON push_tokens (user_id);
CREATE INDEX IF NOT EXISTS push_tokens_session_idx ON push_tokens (session_id);
