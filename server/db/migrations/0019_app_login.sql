-- Stage 51.3 (store app sign-in): short-lived, single-use login secrets for the
-- Capacitor app's Google sign-in through the system browser.
--   kind 'ticket' — minted by the app (POST /api/app/login-ticket, 120 s), consumed
--                   by GET /auth/google/start?app=1; carries the app's guest (or NULL).
--   kind 'code'   — minted by the OAuth callback (60 s), handed to the app in the
--                   com.cardmajlis.app://auth?code=… deep link, exchanged ONCE for a
--                   session token (POST /api/app/session).
-- Only SHA-256(raw + SESSION_SECRET) is stored, never the raw value.
-- challenge = the app's PKCE-style S256 challenge (base64url SHA-256 of a verifier the
-- app keeps): set on the ticket, carried through the OAuth state onto the code; the code
-- is only exchanged with the matching verifier, so an intercepted deep link is useless.
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS app_login_codes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL CHECK (kind IN ('ticket', 'code')),
  code_hash   text NOT NULL UNIQUE,
  user_id     uuid REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  challenge   text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS app_login_codes_expires_idx ON app_login_codes (expires_at);
