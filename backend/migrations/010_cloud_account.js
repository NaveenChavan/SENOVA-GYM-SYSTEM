module.exports = {
  version: 10,
  name: "cloud_account",
  up(db) {
    db.exec(`CREATE TABLE cloud_account (
      id INTEGER PRIMARY KEY CHECK (id = 1), accountId TEXT, email TEXT,
      lastLeaseJson TEXT, lastRefreshAt TEXT
    )`);
  },
};
