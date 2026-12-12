module.exports = {
  version: 14,
  name: "membership_cycle_charge",
  up(db) {
    db.exec("ALTER TABLE members ADD COLUMN cycleCharge REAL CHECK (cycleCharge >= 0)");
  },
};
