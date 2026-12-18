module.exports = {
  version:16, name:"diet_workspace",
  up(db) {
    db.exec(`
      CREATE TABLE diet_local_entries (
        id TEXT PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        consent_version INTEGER NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('label','recipe','supplement')),
        payload TEXT NOT NULL CHECK(json_valid(payload)),
        FOREIGN KEY(member_id,consent_version) REFERENCES diet_consent_receipts(member_id,version) DEFERRABLE INITIALLY DEFERRED
      ) STRICT;
      CREATE INDEX diet_local_member ON diet_local_entries(member_id,consent_version,kind);
      CREATE TABLE diet_progress (
        id INTEGER PRIMARY KEY AUTOINCREMENT, member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        consent_version INTEGER NOT NULL, taken_on TEXT NOT NULL CHECK(length(taken_on)=10),
        payload TEXT NOT NULL CHECK(json_valid(payload)),
        FOREIGN KEY(member_id,consent_version) REFERENCES diet_consent_receipts(member_id,version) DEFERRABLE INITIALLY DEFERRED
      ) STRICT;
      CREATE INDEX diet_progress_member ON diet_progress(member_id,consent_version,taken_on);
    `);
  }
};
