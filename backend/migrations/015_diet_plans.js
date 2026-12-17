module.exports = {
  version: 15,
  name: "diet_plans",
  up(db) {
    db.exec(`
CREATE TABLE diet_consent_receipts (
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  notice_version TEXT NOT NULL CHECK (length(notice_version) BETWEEN 1 AND 64),
  decision TEXT NOT NULL CHECK (decision IN ('granted', 'withdrawn')),
  changed_at TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('owner', 'staff')),
  PRIMARY KEY (member_id, version),
  CHECK (decision <> 'withdrawn' OR actor_role = 'owner')
) STRICT;

CREATE TABLE diet_supplements (id TEXT PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE, consent_version INTEGER NOT NULL, food_json TEXT NOT NULL CHECK(json_valid(food_json)), FOREIGN KEY(member_id,consent_version) REFERENCES diet_consent_receipts(member_id,version) DEFERRABLE INITIALLY DEFERRED) STRICT;

CREATE TABLE diet_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL UNIQUE REFERENCES members(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  UNIQUE (id, member_id)
) STRICT;

CREATE TABLE diet_plan_revisions (
  plan_id INTEGER NOT NULL,
  member_id INTEGER NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  edit_version INTEGER NOT NULL CHECK (edit_version >= 1),
  source_revision INTEGER CHECK (source_revision < revision),
  state TEXT NOT NULL CHECK (state IN ('draft', 'finalized', 'superseded', 'abandoned')),
  consent_version INTEGER NOT NULL CHECK (consent_version >= 1),
  start_on TEXT NOT NULL CHECK (length(start_on) = 10),
  review_on TEXT NOT NULL CHECK (length(review_on) = 10 AND review_on > start_on),
  policy_version TEXT NOT NULL CHECK (length(policy_version) BETWEEN 1 AND 64),
  catalog_version TEXT NOT NULL CHECK (length(catalog_version) BETWEEN 1 AND 64),
  algorithm_version TEXT CHECK (length(algorithm_version) BETWEEN 1 AND 64),
  seed_hex TEXT CHECK (length(seed_hex) = 64 AND seed_hex NOT GLOB '*[^0-9a-f]*'),
  intake_json TEXT NOT NULL CHECK (
    json_valid(intake_json) AND json_type(intake_json) = 'object'
    AND length(CAST(intake_json AS BLOB)) BETWEEN 2 AND 32768
  ),
  schedule_json TEXT NOT NULL CHECK (
    json_valid(schedule_json) AND json_type(schedule_json) = 'array'
    AND length(CAST(schedule_json AS BLOB)) BETWEEN 2 AND 131072
  ),
  calculated_json TEXT NOT NULL CHECK (
    json_valid(calculated_json) AND json_type(calculated_json) = 'object'
    AND length(CAST(calculated_json AS BLOB)) BETWEEN 2 AND 262144
  ),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finalized_at TEXT,
  finalize_request_id TEXT CHECK (length(finalize_request_id) = 36),
  finalize_expected_version INTEGER CHECK (finalize_expected_version >= 1),
  PRIMARY KEY (plan_id, revision),
  UNIQUE (plan_id, finalize_request_id),
  FOREIGN KEY (plan_id, member_id) REFERENCES diet_plans(id, member_id) ON DELETE CASCADE,
  FOREIGN KEY (member_id, consent_version) REFERENCES diet_consent_receipts(member_id, version)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (plan_id, source_revision) REFERENCES diet_plan_revisions(plan_id, revision)
    DEFERRABLE INITIALLY DEFERRED,
  CHECK ((algorithm_version IS NULL) = (seed_hex IS NULL)),
  CHECK (
    (state IN ('draft', 'abandoned') AND finalized_at IS NULL
      AND finalize_request_id IS NULL AND finalize_expected_version IS NULL)
    OR
    (state IN ('finalized', 'superseded') AND finalized_at IS NOT NULL
      AND finalize_request_id IS NOT NULL AND finalize_expected_version IS NOT NULL)
  )
) STRICT;

CREATE UNIQUE INDEX diet_one_draft_per_plan
  ON diet_plan_revisions(plan_id) WHERE state = 'draft';
CREATE UNIQUE INDEX diet_one_current_final_per_plan
  ON diet_plan_revisions(plan_id) WHERE state = 'finalized';
CREATE INDEX diet_revisions_member_consent
  ON diet_plan_revisions(member_id, consent_version);
CREATE INDEX diet_reviews
  ON diet_plan_revisions(state, review_on, plan_id);
    `);
  },
};
