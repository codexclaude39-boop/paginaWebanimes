-- AnimeArena: esquema inicial
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE animes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  color text NOT NULL DEFAULT '#7c3aed',
  color2 text NOT NULL DEFAULT '#0ea5e9',
  emblem text NOT NULL DEFAULT '',
  cover_url text,
  year_start int,
  studio text,
  genres text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE characters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  anime_id uuid NOT NULL REFERENCES animes(id) ON DELETE CASCADE,
  name text NOT NULL,
  aliases text[] NOT NULL DEFAULT '{}',
  description text NOT NULL DEFAULT '',
  image_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (anime_id, name)
);

CREATE TABLE cosmetics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('avatar','frame','badge','title','cover')),
  key text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  asset_url text,
  style jsonb NOT NULL DEFAULT '{}',
  unlock_rule text NOT NULL DEFAULT 'default', -- default | level:N | streak:N | wins:N | achievement:KEY | rank:TIER
  sort int NOT NULL DEFAULT 0
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL UNIQUE,
  username citext NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  email_verified_at timestamptz,
  timezone text NOT NULL DEFAULT 'Europe/Madrid',
  timezone_changed_at timestamptz,
  avatar_url text,
  cover_url text,
  bio text NOT NULL DEFAULT '',
  favorite_anime_id uuid REFERENCES animes(id) ON DELETE SET NULL,
  favorite_character text NOT NULL DEFAULT '',
  frame_key text,
  title_key text,
  badge_keys text[] NOT NULL DEFAULT '{}',
  xp int NOT NULL DEFAULT 0,
  level int NOT NULL DEFAULT 1,
  mmr int NOT NULL DEFAULT 900,
  peak_mmr int NOT NULL DEFAULT 900,
  ranked_games int NOT NULL DEFAULT 0,
  games_played int NOT NULL DEFAULT 0,
  wins int NOT NULL DEFAULT 0,
  losses int NOT NULL DEFAULT 0,
  draws int NOT NULL DEFAULT 0,
  abandons int NOT NULL DEFAULT 0,
  total_score bigint NOT NULL DEFAULT 0,
  best_score int NOT NULL DEFAULT 0,
  best_position int,
  correct_answers int NOT NULL DEFAULT 0,
  answered_questions int NOT NULL DEFAULT 0,
  responses int NOT NULL DEFAULT 0,
  total_answer_ms bigint NOT NULL DEFAULT 0,
  best_answer_streak int NOT NULL DEFAULT 0,
  current_streak int NOT NULL DEFAULT 0,
  best_streak int NOT NULL DEFAULT 0,
  last_active_day date,
  banned_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  user_agent text,
  ip text
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE email_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('verify','reset')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_cosmetics (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cosmetic_id uuid NOT NULL REFERENCES cosmetics(id) ON DELETE CASCADE,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, cosmetic_id)
);

CREATE TABLE achievements (
  key text PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL,
  icon text NOT NULL DEFAULT '🏅',
  xp int NOT NULL DEFAULT 50
);

CREATE TABLE user_achievements (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_key text NOT NULL REFERENCES achievements(key) ON DELETE CASCADE,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, achievement_key)
);

CREATE TABLE gallery_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('avatar','cover')),
  url text NOT NULL,
  name text NOT NULL DEFAULT '',
  license text NOT NULL,
  attribution text NOT NULL DEFAULT '',
  anime_id uuid REFERENCES animes(id) ON DELETE SET NULL,
  approved boolean NOT NULL DEFAULT true,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  url text NOT NULL,
  bytes int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE friendships (
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('pending','accepted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);

-- ---------- Questions ----------
CREATE TABLE questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('mcq','tf','order','match')),
  prompt text NOT NULL,
  options jsonb,               -- mcq: [{id,text}] x4
  correct_option_id text,      -- mcq
  payload jsonb NOT NULL DEFAULT '{}', -- clues[], items[] (in correct order), pairs[], is_true
  explanation text NOT NULL,
  anime_id uuid NOT NULL REFERENCES animes(id) ON DELETE CASCADE,
  category text NOT NULL,
  difficulty text NOT NULL CHECK (difficulty IN ('easy','normal','hard','expert')),
  modes text[] NOT NULL DEFAULT '{}',
  source text NOT NULL DEFAULT 'anime' CHECK (source IN ('anime','manga')),
  arc text,
  season text,
  episode text,
  chapter text,
  verification_source text NOT NULL DEFAULT '',
  fact_key text,
  normalized_hash text NOT NULL UNIQUE,
  normalized_text text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  origin text NOT NULL DEFAULT 'seed' CHECK (origin IN ('seed','ai','admin')),
  ai_verification jsonb,
  review_note text,
  times_used int NOT NULL DEFAULT 0,
  times_answered int NOT NULL DEFAULT 0,
  times_correct int NOT NULL DEFAULT 0,
  last_used_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (type <> 'mcq' OR (jsonb_array_length(options) = 4 AND correct_option_id IS NOT NULL))
);
CREATE INDEX questions_pick_idx ON questions(status, anime_id, type, difficulty);
CREATE INDEX questions_trgm_idx ON questions USING gin (normalized_text gin_trgm_ops);

CREATE TABLE question_characters (
  question_id uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  PRIMARY KEY (question_id, character_id)
);

CREATE TABLE user_question_history (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  times_seen int NOT NULL DEFAULT 1,
  last_correct boolean,
  PRIMARY KEY (user_id, question_id)
);

CREATE TABLE ai_generation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  anime_id uuid REFERENCES animes(id) ON DELETE CASCADE,
  qtype text NOT NULL,
  category text,
  difficulty text NOT NULL,
  include_manga boolean NOT NULL DEFAULT false,
  requested int NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
  generated int NOT NULL DEFAULT 0,
  accepted int NOT NULL DEFAULT 0,
  rejected int NOT NULL DEFAULT 0,
  error text,
  input_tokens int NOT NULL DEFAULT 0,
  output_tokens int NOT NULL DEFAULT 0,
  triggered_by text NOT NULL DEFAULT 'auto',
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

-- ---------- Rooms & matches ----------
CREATE TABLE rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  host_id uuid REFERENCES users(id) ON DELETE SET NULL,
  config jsonb NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','playing','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);
CREATE UNIQUE INDEX rooms_open_code_idx ON rooms(code) WHERE status <> 'closed';

CREATE TABLE matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid REFERENCES rooms(id) ON DELETE SET NULL,
  config jsonb NOT NULL,
  mode text NOT NULL,
  difficulty text NOT NULL,
  ranked boolean NOT NULL DEFAULT false,
  include_manga boolean NOT NULL DEFAULT false,
  player_count int NOT NULL,
  rounds int NOT NULL,
  status text NOT NULL DEFAULT 'playing' CHECK (status IN ('playing','finished','aborted')),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX matches_ended_idx ON matches(ended_at);

CREATE TABLE match_players (
  match_id uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  final_position int,
  score int NOT NULL DEFAULT 0,
  correct int NOT NULL DEFAULT 0,
  answered int NOT NULL DEFAULT 0,
  avg_ms int,
  best_streak int NOT NULL DEFAULT 0,
  abandoned boolean NOT NULL DEFAULT false,
  result text CHECK (result IN ('win','loss','draw','abandon','solo')),
  mmr_before int,
  mmr_after int,
  xp_gained int NOT NULL DEFAULT 0,
  valid boolean NOT NULL DEFAULT false,
  PRIMARY KEY (match_id, user_id)
);
CREATE INDEX match_players_user_idx ON match_players(user_id);

CREATE TABLE match_rounds (
  match_id uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  round_no int NOT NULL,
  question_id uuid REFERENCES questions(id) ON DELETE SET NULL,
  extra_question_id uuid REFERENCES questions(id) ON DELETE SET NULL,
  shown jsonb NOT NULL,
  solution jsonb NOT NULL,
  started_at timestamptz,
  PRIMARY KEY (match_id, round_no)
);

CREATE TABLE match_answers (
  match_id uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  round_no int NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer jsonb,
  correct boolean NOT NULL,
  partial real NOT NULL DEFAULT 0,
  points int NOT NULL DEFAULT 0,
  ms int,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, round_no, user_id)
);

-- ---------- Progression & stats ----------
CREATE TABLE daily_activity (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day date NOT NULL,
  games int NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE mmr_history (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id uuid REFERENCES matches(id) ON DELETE SET NULL,
  mmr_before int NOT NULL,
  mmr_after int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mmr_history_user_idx ON mmr_history(user_id, created_at);

CREATE TABLE user_dimension_stats (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dimension text NOT NULL CHECK (dimension IN ('mode','anime','difficulty','category')),
  key text NOT NULL,
  games int NOT NULL DEFAULT 0,
  wins int NOT NULL DEFAULT 0,
  answered int NOT NULL DEFAULT 0,
  correct int NOT NULL DEFAULT 0,
  points bigint NOT NULL DEFAULT 0,
  best_score int NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, dimension, key)
);
CREATE INDEX user_dimension_rank_idx ON user_dimension_stats(dimension, key);

CREATE TABLE settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE error_logs (
  id bigserial PRIMARY KEY,
  level text NOT NULL DEFAULT 'error',
  source text NOT NULL,
  message text NOT NULL,
  stack text,
  context jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

