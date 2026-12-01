-- Stage 45 (profile levels): the cosmetic look a player wears. The LEVEL itself is
-- not stored — it is derived from online_matches / games / solitaire_results /
-- user_stats (src/progress/levels.ts). Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS user_looks (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  frame       text,
  color       text,
  badge       text,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS game_players_user_idx ON game_players (user_id) WHERE user_id IS NOT NULL;
