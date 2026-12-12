module.exports = {
  version: 12,
  name: "shared_member_phones",
  up(db) {
    db.exec(`
      DROP INDEX IF EXISTS idx_members_phone_unique;
      CREATE INDEX IF NOT EXISTS idx_members_phone ON members(phone);
    `);
  },
};
