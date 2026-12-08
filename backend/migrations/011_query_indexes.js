module.exports = {
  version: 11,
  name: "query_indexes",
  up(db) {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_att_date ON attendance(date);
      CREATE INDEX IF NOT EXISTS idx_att_member_date ON attendance(memberId, date);
      CREATE INDEX IF NOT EXISTS idx_members_expiry ON members(expiryDate);
    `);
  },
};
