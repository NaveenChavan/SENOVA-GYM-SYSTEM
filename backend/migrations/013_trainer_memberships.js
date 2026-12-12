module.exports = {
  version: 13,
  name: "trainer_memberships",
  up(db) {
    db.exec(`
      ALTER TABLE members ADD COLUMN member_type TEXT NOT NULL DEFAULT 'member' CHECK (member_type IN ('member', 'trainer'));
      ALTER TABLE members ADD COLUMN trainerId INTEGER REFERENCES trainers(id) ON DELETE SET NULL;
      CREATE UNIQUE INDEX idx_members_trainer ON members(trainerId) WHERE trainerId IS NOT NULL;

      CREATE TRIGGER trainer_member_balance_insert BEFORE INSERT ON members
      WHEN NEW.member_type = 'trainer' AND (COALESCE(NEW.amountPaid, 0) != 0 OR COALESCE(NEW.amountPending, 0) != 0)
      BEGIN SELECT RAISE(ABORT, 'Trainer memberships do not have payments or dues.'); END;

      CREATE TRIGGER trainer_member_balance_update BEFORE UPDATE OF member_type, amountPaid, amountPending ON members
      WHEN NEW.member_type = 'trainer' AND (COALESCE(NEW.amountPaid, 0) != 0 OR COALESCE(NEW.amountPending, 0) != 0)
      BEGIN SELECT RAISE(ABORT, 'Trainer memberships do not have payments or dues.'); END;

      CREATE TRIGGER trainer_member_payment BEFORE INSERT ON payments
      WHEN EXISTS(SELECT 1 FROM members WHERE id = NEW.memberId AND member_type = 'trainer')
      BEGIN SELECT RAISE(ABORT, 'Trainer memberships do not have payments or dues.'); END;
    `);
  },
};
