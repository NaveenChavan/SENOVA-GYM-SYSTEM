module.exports = {
  version: 9,
  name: "measurements",
  up(db) {
    db.exec(`CREATE TABLE measurements (
      id INTEGER PRIMARY KEY AUTOINCREMENT, memberId INTEGER NOT NULL, takenOn TEXT NOT NULL,
      weightKg REAL, bodyFatPct REAL, chestCm REAL, waistCm REAL, hipsCm REAL, notes TEXT
    )`);
  },
};
