CREATE TABLE activations (
  id TEXT PRIMARY KEY NOT NULL,
  licenseId TEXT NOT NULL REFERENCES licenses(id),
  machineHash TEXT NOT NULL,
  firstSeen TEXT NOT NULL,
  lastSeen TEXT,
  appVersion TEXT,
  UNIQUE (licenseId, machineHash)
);
CREATE INDEX idx_activations_machine ON activations(machineHash, licenseId);
CREATE UNIQUE INDEX idx_licenses_one_trial ON licenses(accountId) WHERE plan = 'trial';
