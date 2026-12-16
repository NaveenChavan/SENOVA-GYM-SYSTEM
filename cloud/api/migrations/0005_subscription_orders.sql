CREATE TABLE subscription_orders (
  id TEXT PRIMARY KEY NOT NULL,
  accountId TEXT NOT NULL REFERENCES accounts(id),
  requestKey TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('monthly', 'annual')),
  amountPaise INTEGER NOT NULL CHECK (
    (plan = 'monthly' AND amountPaise = 50000) OR (plan = 'annual' AND amountPaise = 500000)
  ),
  recipientVpa TEXT NOT NULL,
  recipient TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  claimedReference TEXT CHECK (length(claimedReference) = 12 AND claimedReference NOT GLOB '*[^0-9]*'),
  submittedAt TEXT,
  UNIQUE (accountId, requestKey),
  CHECK ((claimedReference IS NULL) = (submittedAt IS NULL))
);

CREATE INDEX idx_subscription_orders_account_created ON subscription_orders(accountId, createdAt);
CREATE INDEX idx_subscription_orders_pending ON subscription_orders(id) WHERE submittedAt IS NOT NULL;

CREATE TABLE subscription_approvals (
  orderId TEXT PRIMARY KEY NOT NULL REFERENCES subscription_orders(id),
  reference TEXT UNIQUE NOT NULL CHECK (length(reference) = 12 AND reference NOT GLOB '*[^0-9]*'),
  approvedAt TEXT NOT NULL,
  licenseExpiresAt TEXT NOT NULL,
  auditId TEXT UNIQUE NOT NULL
);
