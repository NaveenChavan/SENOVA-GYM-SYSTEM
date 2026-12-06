function up(db) {
  db.exec(`CREATE TABLE app_users (
    role TEXT PRIMARY KEY,
    pinHash TEXT NOT NULL,
    salt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  )`);
}

module.exports = { version: 5, name: "app_users", up };
