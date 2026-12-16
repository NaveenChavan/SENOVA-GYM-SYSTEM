CREATE TABLE payu_test_orders (
  id TEXT PRIMARY KEY NOT NULL,
  merchantTransactionId TEXT UNIQUE NOT NULL CHECK (length(merchantTransactionId) = 24),
  accountId TEXT NOT NULL REFERENCES accounts(id),
  requestKey TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('monthly', 'annual')),
  amountPaise INTEGER NOT NULL CHECK (
    (plan = 'monthly' AND amountPaise = 50000) OR (plan = 'annual' AND amountPaise = 500000)
  ),
  createdAt TEXT NOT NULL,
  failedAt TEXT,
  UNIQUE (accountId, requestKey)
);
CREATE INDEX idx_payu_test_orders_account_created ON payu_test_orders(accountId, createdAt);

CREATE TABLE payu_test_payments (
  orderId TEXT PRIMARY KEY NOT NULL REFERENCES payu_test_orders(id),
  providerPaymentId TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL CHECK (status = 'captured'),
  verifiedAt TEXT NOT NULL,
  licenseExpiresAt TEXT NOT NULL,
  auditId TEXT UNIQUE NOT NULL
);
