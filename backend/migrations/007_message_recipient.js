module.exports = {
  version: 7,
  name: "message_recipient",
  up(db) {
    db.exec("ALTER TABLE message_log ADD COLUMN recipientVerified INTEGER NOT NULL DEFAULT 0");
  },
};
