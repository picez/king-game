-- Stage 46.1 (level rewards, part 2): the looks added after the first three — title,
-- avatar, card back, felt, win effect, win tune, card trail — as one JSON object. The
-- server re-checks every value against the level on read and on save
-- (src/progress/levels.ts allowedLooks), so nothing unknown or unearned is ever served.
-- Idempotent: safe to re-run.

ALTER TABLE user_looks ADD COLUMN IF NOT EXISTS more jsonb NOT NULL DEFAULT '{}'::jsonb;
