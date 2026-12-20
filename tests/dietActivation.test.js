const test=require("node:test");
const assert=require("node:assert/strict");
const {assets,reviewedAssets}=require("../backend/diet/catalog");
const {prepareRelease,reviewRelease}=require("../scripts/prepare-diet-general-release");

test("production release loads the exact Owner-authorized regional candidate in packaged mode",()=>{
  const production=assets(true,{SENOVA_DIET_SYNTHETIC:"1"});
  assert.ok(production,"Diet Plans must be enabled in the released build");
  assert.equal(production.mode,undefined);
  assert.equal(production.policy.status,"owner-reviewed general guidance");
  assert.equal(production.policyApproval.approver,"Naveen");
  assert.equal(production.policyApproval.kind,"owner-general-guidance");
  assert.equal(production.foods.length,359);
  const expected=prepareRelease({...reviewRelease(),owner:production.policyApproval.approver,date:production.policyApproval.date,confirm:true});
  assert.deepEqual(require("../backend/diet/approved-policy.json"),expected.policyBundle);
  assert.deepEqual(require("../backend/diet/approved-catalog.json"),expected.catalogBundle);
  assert.deepEqual(require("../backend/diet/release.json"),{...expected.release,enabled:true});
});

test("switch off and mismatched or missing review assets fail closed",()=>{
  const {policyBundle,catalogBundle,release}=prepareRelease({...reviewRelease(),owner:"Test fixture",date:"2026-12-20",confirm:true});
  assert.equal(reviewedAssets(release,policyBundle,catalogBundle),null);
  const enabled={...release,enabled:true};
  assert.ok(reviewedAssets(enabled,policyBundle,catalogBundle));
  assert.equal(reviewedAssets({...enabled,policyDigest:"wrong"},policyBundle,catalogBundle),null);
  assert.equal(reviewedAssets(enabled,policyBundle,undefined),null);
  assert.equal(reviewedAssets(enabled,{...policyBundle,content:{...policyBundle.content,fibreG:0}},catalogBundle),null);
});
