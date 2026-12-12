-- Stage 59 — tournaments. A tournament is joined by code while `open`; its creator starts
-- it, and from then on the whole bracket (rounds, tables, winners, seed) lives in `bracket`
-- (see src/tournament/bracket.ts). Players are rows of their own so an account deletion
-- removes them; the bracket keeps only account ids, names are read live.
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS tournaments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,
  game_type    text NOT NULL,
  size         int  NOT NULL,
  visibility   text NOT NULL DEFAULT 'public',
  status       text NOT NULL DEFAULT 'open',
  creator_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  club_id      uuid REFERENCES clubs(id) ON DELETE SET NULL,
  bracket      jsonb,
  champion_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  champion_xp  int  NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  started_at   timestamptz,
  finished_at  timestamptz
);

CREATE TABLE IF NOT EXISTS tournament_players (
  tournament_id uuid NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tournament_id, user_id)
);

CREATE INDEX IF NOT EXISTS tournaments_status_idx ON tournaments (status, created_at);
CREATE INDEX IF NOT EXISTS tournament_players_user_idx ON tournament_players (user_id);
CREATE INDEX IF NOT EXISTS tournaments_champion_idx ON tournaments (champion_id) WHERE champion_id IS NOT NULL;
