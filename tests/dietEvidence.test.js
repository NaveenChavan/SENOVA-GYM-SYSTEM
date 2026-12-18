const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const policy = require("../backend/diet/policy.json");
const { targets } = require("../backend/diet/engine");
const { dietHtml } = require("../backend/diet/service");
const root = path.join(__dirname, "..");
test("all draft parameters have evidence metadata and verified source IDs", () => {
  const register = fs.readFileSync(path.join(root, "docs/evidence/evidence-register.md"), "utf8");
  const ids = new Set([...register.matchAll(/^\| (E-\d{3}) \|/gm)].map(m => m[1]));
  assert.equal(ids.size, 81);
  const excluded = new Set([...fs.readFileSync(path.join(root, "docs/evidence/unverified.md"), "utf8")
    .matchAll(/^\| (E-\d{3}) \|/gm)].map(m=>m[1]));
  assert.equal(excluded.size,16);
  for(const file of ["rules.md","policy-vs-evidence.md","dietitian-questions.md","data-licences.md"]){
    const text=fs.readFileSync(path.join(root,"docs/evidence",file),"utf8");
    for(const id of text.match(/E-\d{3}/g) ?? []) assert.ok(ids.has(id) && !excluded.has(id),file+" "+id);
  }
  for (const key of Object.keys(policy).filter(k => k !== "evidence")) {
    assert.ok(policy.evidence[key]?.basis, key);
  }
  for (const record of Object.values(policy.evidence)) {
    assert.ok(["evidence-informed", "practice-based"].includes(record.basis));
    assert.ok(record.rationale);
    assert.ok(record.source_ids.every(id => ids.has(id)));
  }
});
test("undernutrition and low energy availability require explicit negative answers", () => {
  const screen = Object.fromEntries(policy.flags.map(k => [k, "no"]));
  const intake = {age:30,kg:70,cm:175,sex:"male",goal:"maintain",activity:"seated",workouts:[],diet:"vegetarian",allergies:[],exclude:[],screen};
  assert.throws(() => targets(intake,policy), /REFERRAL_REQUIRED/);
  for (const key of ["undernutrition","low_energy_availability"]) {
    assert.throws(() => targets({...intake,screen:{...screen,undernutrition:"no",low_energy_availability:"no",[key]:"yes"}},policy), /REFERRAL_REQUIRED/);
  }
});
test("historical PDF includes why page and does not assert approval for synthetic plans", () => {
  const html = dietHtml({member:"Fixture",row:{revision:1,state:"finalized",review_on:"2027-01-01",start_on:"2026-12-25"},schedule:[],calculated:{}});
  assert.match(html,/Why this plan/);
  assert.doesNotMatch(html,/research-informed, dietitian-approved/);
});
test("why page uses snapshot citations and approved wording only with documented approval", () => {
  const {whySnapshot,whyHtml} = require("../backend/diet/evidence");
  const intake = {workouts:[{}],goal:"fat_loss"};
  const target={kcal:1800,protein:[95,115]};
  const draft=whyHtml({target,why:whySnapshot(policy,intake)});
  for (const id of ["E-024","E-002","E-005"]) assert.match(draft,new RegExp(id));
  assert.match(draft,/practice-based/);
  assert.match(draft,/pending dietitian approval/);
  assert.doesNotMatch(draft,/research-informed, dietitian-approved/);
  const approvedPolicy={...policy,status:"approved"};
  assert.doesNotMatch(whyHtml({target,why:whySnapshot(approvedPolicy,intake)}),/research-informed, dietitian-approved/);
  assert.match(whyHtml({target,why:whySnapshot(approvedPolicy,intake,{approver:"synthetic fixture",date:"2026-12-19",hash:"fixture"})}),/research-informed, dietitian-approved/);
});
