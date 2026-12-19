const tables=["diet_consent_receipts","diet_plans","diet_plan_revisions","diet_supplements"];
function checkDietIntegrity(db) {
  const present=new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").pluck().all());
  let required=db.pragma("user_version",{simple:true})>=16?[...tables,"diet_local_entries","diet_progress"]:tables;
  if(db.pragma("user_version",{simple:true})>=17)required=[...required,"trainer_pins","diet_staff_withdrawals","diet_intake_checkpoints","diet_plan_reviews","diet_approval_receipts","diet_pdf_exports"];
  if(required.some(t=>!present.has(t)||db.pragma("foreign_key_check("+t+")").length))throw new Error("Invalid diet plan backup.");
  const orphan=db.prepare(`SELECT 1 FROM diet_plan_revisions r JOIN diet_consent_receipts c
    ON c.member_id=r.member_id AND c.version=r.consent_version
    WHERE c.decision <> 'granted' OR
    (r.state='draft' AND c.version<>(SELECT max(version) FROM diet_consent_receipts WHERE member_id=r.member_id))
    OR json_array_length(r.schedule_json) NOT IN (7,14,21,28) LIMIT 1`).get();
  if(db.pragma("user_version",{simple:true})>=17&&db.prepare("SELECT 1 FROM diet_plan_revisions r JOIN diet_staff_withdrawals w ON w.member_id=r.member_id AND w.version>r.consent_version WHERE r.state='draft' LIMIT 1").get())throw new Error("Invalid diet withdrawal state in backup.");
  if(orphan)throw new Error("Invalid diet plan state in backup.");
}
module.exports={checkDietIntegrity};
