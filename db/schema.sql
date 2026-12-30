-- Gambit Journal PostgreSQL Auth, Cloud Sync & Full Progress Schema (Idempotent)
-- Compatible with Neon, Supabase, Vercel Postgres, Railway, and local PostgreSQL.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS user_game_snapshots (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revision BIGINT NOT NULL DEFAULT 0,
  games_json TEXT NOT NULL DEFAULT '[]',
  deleted BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_puzzle_attempts (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_id TEXT NOT NULL,
  puzzle_id TEXT NOT NULL,
  content_version TEXT NOT NULL DEFAULT '1',
  session_id TEXT NOT NULL DEFAULT 'default',
  mode TEXT NOT NULL DEFAULT 'rated',
  outcome TEXT,
  moves_json TEXT NOT NULL DEFAULT '[]',
  wrong_move_count INT NOT NULL DEFAULT 0,
  hint_count INT NOT NULL DEFAULT 0,
  solution_revealed BOOLEAN NOT NULL DEFAULT FALSE,
  independent_first_correct BOOLEAN,
  active_duration_ms INT,
  rating_policy_version TEXT NOT NULL DEFAULT 'v2-independent-first',
  rating_delta INT NOT NULL DEFAULT 0,
  rated_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, attempt_id)
);

CREATE INDEX IF NOT EXISTS idx_user_puzzle_attempts_puzzle ON user_puzzle_attempts(user_id, puzzle_id);

CREATE TABLE IF NOT EXISTS user_puzzle_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  puzzle_id TEXT NOT NULL,
  latest_outcome TEXT,
  ever_solved_independently BOOLEAN NOT NULL DEFAULT FALSE,
  attempts INT NOT NULL DEFAULT 0,
  independent_solves INT NOT NULL DEFAULT 0,
  assisted_solves INT NOT NULL DEFAULT 0,
  failed_attempts INT NOT NULL DEFAULT 0,
  first_solved_at TIMESTAMPTZ,
  last_solved_at TIMESTAMPTZ,
  last_attempt_at TIMESTAMPTZ,
  mastery_state TEXT NOT NULL DEFAULT 'NEW',
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  revision INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, puzzle_id)
);

CREATE TABLE IF NOT EXISTS user_rating_ledger (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_id TEXT NOT NULL,
  puzzle_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  rating_policy_version TEXT NOT NULL,
  rating_before INT NOT NULL,
  rating_after INT NOT NULL,
  delta INT NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, attempt_id)
);

CREATE TABLE IF NOT EXISTS user_srs_mistakes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mistake_id TEXT NOT NULL,
  fen TEXT NOT NULL,
  best_move TEXT NOT NULL,
  played_move TEXT,
  loss_cp INT,
  source TEXT NOT NULL,
  source_game_id TEXT,
  source_ply INT,
  puzzle_id TEXT,
  objective TEXT,
  scheduler_version TEXT,
  label TEXT,
  interval_days DOUBLE PRECISION NOT NULL DEFAULT 0,
  ease DOUBLE PRECISION NOT NULL DEFAULT 2.5,
  repetitions INT NOT NULL DEFAULT 0,
  due_at BIGINT NOT NULL DEFAULT 0,
  mastered BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL DEFAULT 0,
  last_reviewed_at BIGINT,
  PRIMARY KEY (user_id, mistake_id)
);

CREATE INDEX IF NOT EXISTS idx_user_srs_mistakes_due ON user_srs_mistakes(user_id, due_at);

CREATE TABLE IF NOT EXISTS user_personal_puzzles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  puzzle_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, puzzle_id)
);

CREATE TABLE IF NOT EXISTS user_state_kv (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  state_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, state_key)
);
