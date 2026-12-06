module.exports = {
  version: 8,
  name: "enquiries",
  up(db) {
    db.exec(`CREATE TABLE enquiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL, source TEXT,
      status TEXT NOT NULL DEFAULT 'new', nextFollowUp TEXT, notes TEXT, createdAt TEXT NOT NULL, convertedMemberId INTEGER
    )`);
  },
};
