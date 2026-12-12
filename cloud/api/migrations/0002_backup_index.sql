CREATE TABLE licenses (
  id TEXT PRIMARY KEY NOT NULL,
  accountId TEXT NOT NULL REFERENCES accounts(id),
  plan TEXT NOT NULL,
  status TEXT NOT NULL,
  startsAt TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  maxMachines INTEGER NOT NULL,
  features TEXT NOT NULL
);
CREATE INDEX idx_licenses_account ON licenses(accountId, status, expiresAt);

CREATE TABLE backups (
  id TEXT PRIMARY KEY NOT NULL,
  accountId TEXT NOT NULL REFERENCES accounts(id),
  objectKey TEXT UNIQUE NOT NULL,
  sizeBytes INTEGER NOT NULL CHECK (sizeBytes BETWEEN 1 AND 500000000),
  sha256 TEXT NOT NULL,
  appVersion TEXT NOT NULL,
  schemaVersion INTEGER NOT NULL,
  createdAt TEXT NOT NULL,
  tier TEXT CHECK (tier IN ('daily', 'weekly', 'monthly')),
  deletedAt TEXT
);
CREATE INDEX idx_backups_account ON backups(accountId, deletedAt, createdAt);
