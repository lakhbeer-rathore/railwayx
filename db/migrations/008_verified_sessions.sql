ALTER TABLE users ADD COLUMN email_verified_at timestamptz;
ALTER TABLE users ALTER COLUMN phone TYPE varchar(16);

CREATE TABLE auth_challenges (
  id uuid PRIMARY KEY,
  purpose text NOT NULL CHECK (purpose IN ('REGISTER', 'VERIFY', 'RESET')),
  email text NOT NULL,
  user_id integer REFERENCES users(id) ON DELETE CASCADE,
  draft jsonb,
  otp_digest bytea NOT NULL CHECK (octet_length(otp_digest) = 32),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  consumed_at timestamptz,
  CONSTRAINT auth_challenge_draft CHECK (draft IS NULL OR purpose = 'REGISTER')
);
CREATE INDEX auth_challenges_email_created ON auth_challenges(email, created_at DESC);
CREATE INDEX auth_challenges_expiry ON auth_challenges(expires_at);

CREATE TABLE auth_reset_grants (
  token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX auth_reset_grants_user ON auth_reset_grants(user_id);
CREATE INDEX auth_reset_grants_expiry ON auth_reset_grants(expires_at);

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_hash bytea NOT NULL UNIQUE CHECK (octet_length(refresh_hash) = 32),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX auth_sessions_user ON auth_sessions(user_id);
CREATE INDEX auth_sessions_expiry ON auth_sessions(expires_at);
