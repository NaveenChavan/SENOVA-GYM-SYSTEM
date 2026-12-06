module.exports = {
  version: 6,
  name: "receipts",
  up(db) {
    db.exec(`CREATE TABLE receipts (
      no INTEGER PRIMARY KEY AUTOINCREMENT,
      paymentId INTEGER UNIQUE NOT NULL,
      issuedOn TEXT NOT NULL
    )`);
  },
};
