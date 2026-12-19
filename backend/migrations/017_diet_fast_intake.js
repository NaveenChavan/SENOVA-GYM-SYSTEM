module.exports={version:17,name:"diet_fast_intake",up(db){
  db.exec(`
    CREATE TABLE trainer_pins (
      trainer_id INTEGER PRIMARY KEY REFERENCES trainers(id) ON DELETE CASCADE,
      pinHash TEXT NOT NULL, salt TEXT NOT NULL, updatedAt TEXT NOT NULL
    ) STRICT;
    CREATE TABLE diet_staff_withdrawals (
      member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      version INTEGER NOT NULL, notice_version TEXT NOT NULL,
      decision TEXT NOT NULL DEFAULT 'withdrawn' CHECK(decision='withdrawn'),
      changed_at TEXT NOT NULL, actor_role TEXT NOT NULL DEFAULT 'staff' CHECK(actor_role='staff'),
      PRIMARY KEY(member_id,version)
    ) STRICT;
    CREATE TABLE diet_intake_checkpoints (
      member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      consent_version INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)),
      updated_at TEXT NOT NULL, PRIMARY KEY(member_id,consent_version),
      FOREIGN KEY(member_id,consent_version) REFERENCES diet_consent_receipts(member_id,version)
    ) STRICT;
    CREATE TABLE diet_plan_reviews (
      plan_id INTEGER NOT NULL, revision INTEGER NOT NULL, edit_version INTEGER NOT NULL,
      member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      actor_key TEXT NOT NULL, actor_json TEXT NOT NULL CHECK(json_valid(actor_json)), reviewed_at TEXT NOT NULL,
      PRIMARY KEY(plan_id,revision,edit_version,actor_key),
      FOREIGN KEY(plan_id,revision) REFERENCES diet_plan_revisions(plan_id,revision) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE diet_approval_receipts (
      plan_id INTEGER NOT NULL, revision INTEGER NOT NULL,
      member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      actor_json TEXT NOT NULL CHECK(json_valid(actor_json)), approved_at TEXT NOT NULL,
      PRIMARY KEY(plan_id,revision),
      FOREIGN KEY(plan_id,revision) REFERENCES diet_plan_revisions(plan_id,revision) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE diet_pdf_exports (
      id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      plan_id INTEGER NOT NULL, revision INTEGER NOT NULL, language TEXT NOT NULL,
      actor_json TEXT NOT NULL CHECK(json_valid(actor_json)), override_hash TEXT, exported_at TEXT NOT NULL,
      FOREIGN KEY(plan_id,revision) REFERENCES diet_plan_revisions(plan_id,revision) ON DELETE CASCADE
    ) STRICT;
  `);
}};
