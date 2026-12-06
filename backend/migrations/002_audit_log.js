function up(db) {
  db.exec(`CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    actorRole TEXT NOT NULL,
    action TEXT NOT NULL,
    entityType TEXT,
    entityId TEXT,
    beforeJson TEXT,
    afterJson TEXT,
    reason TEXT
  )`);
}

module.exports = { version: 2, name: "audit_log", up };
