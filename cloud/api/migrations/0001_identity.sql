CREATE TABLE accounts (
  id TEXT PRIMARY KEY NOT NULL,
  googleSub TEXT UNIQUE NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'disabled'))
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY NOT NULL,
  accountId TEXT NOT NULL REFERENCES accounts(id),
  tokenHash TEXT UNIQUE NOT NULL,
  createdAt TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  revokedAt TEXT
);
CREATE INDEX idx_sessions_expiry ON sessions(expiresAt);

CREATE TABLE google_nonces (
  nonceHash TEXT PRIMARY KEY NOT NULL,
  expiresAt INTEGER NOT NULL
);
CREATE INDEX idx_google_nonces_expiry ON google_nonces(expiresAt);

CREATE TABLE request_limits (
  scopeHash TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  PRIMARY KEY (scopeHash, bucket)
);
CREATE INDEX idx_request_limits_bucket ON request_limits(bucket);
