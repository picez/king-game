-- Stage 58 — clubs («Меджліси»). A club is a named group of signed-in accounts that joins
-- by an invite code. One club per account (club_members.user_id is the primary key). The
-- owner is a member with role 'owner'; the club row goes when its last member leaves (the
-- repository does that) and a member row goes with its account (cascade).
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS clubs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  emblem      text NOT NULL,
  invite_code text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS club_members (
  user_id   uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  club_id   uuid NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  role      text NOT NULL DEFAULT 'member',
  joined_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS club_members_club_idx ON club_members (club_id, joined_at);
CREATE UNIQUE INDEX IF NOT EXISTS clubs_name_lower_idx ON clubs (lower(name));
