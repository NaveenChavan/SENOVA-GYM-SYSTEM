const test=require("node:test");
const assert=require("node:assert/strict");
const {importRows}=require("../backend/diet/adapters");
const {compileCatalog}=require("../backend/diet/catalog");
const {hash}=require("../backend/diet/engine");
const metrics=[1008,1003,1005,1004,1079];
const nutrients=[145,8.6,19.2,4.31,7.5].map((amount,i)=>({amount,nutrient:{id:metrics[i],unitName:i===0?"kcal":"g"}}));
const data={SurveyFoods:[{fdcId:2707427,foodCode:"41305050",description:"Dal",dataType:"Survey (FNDDS)",foodNutrients:nutrients,
  foodPortions:[{id:298088,portionDescription:"1 cup",gramWeight:240}],inputFoods:[{ingredientCode:"1003",ingredientDescription:"Butter oil, anhydrous",ingredientWeight:4},{ingredientCode:"16070",ingredientDescription:"Lentils, mature seeds, cooked, boiled, without salt",ingredientWeight:96}]}]};
const choice={fdcId:2707427,expectedDescription:"Dal",foodCode:"41305050",portionDescription:"1 cup",portionGrams:240,diet:"vegetarian",allergens:{milk:"contains"},sourceNote:"Survey thick lentil and ghee variant",slots:["lunch","dinner"],manualOnly:false};
test("survey import verifies exact source identity, nutrients and portion weights",()=>{
  const row=importRows("fdc-fndds-2021-2023",data,[choice])[0];
  assert.equal(row.label,"Dal");
  assert.equal(row.sourceVersion,"fndds-2021-2023");
  assert.equal(row.sourcePortion.grams,240);
  assert.equal(row.sourcePortion.description,"1 cup");
  assert.deepEqual(row.per100,[145,8.6,19.2,4.31,7.5]);
  assert.equal(row.provenance.inputFoods.length,2);
  assert.equal(row.allergens.milk,"contains");
  assert.equal(row.allergens.peanut,"unknown");
  assert.equal(compileCatalog({version:"survey-test",rows:[row]}).length,1);
  assert.throws(()=>importRows("fdc-fndds-2021-2023",data,[{...choice,expectedDescription:"Homemade dal tadka"}]),/SOURCE_MISMATCH/);
  assert.throws(()=>importRows("fdc-fndds-2021-2023",data,[{...choice,portionGrams:150}]),/SOURCE_MISMATCH/);
});
test("owner general-guidance review has truthful status and digest requirements",()=>{
  const {releasePolicyAccepted}=require("../backend/diet/catalog");
  const content={status:"owner-reviewed general guidance",reviewMode:"owner-general-guidance"};
  const bundle={content,approval:{kind:"owner-general-guidance",approver:"Owner fixture",date:"2026-12-20",hash:hash(content)}};
  assert.ok(releasePolicyAccepted(bundle,hash(bundle)));
  assert.equal(releasePolicyAccepted(bundle,"incorrect"),false);
  assert.equal(releasePolicyAccepted({...bundle,approval:{...bundle.approval,kind:"dietitian"}},hash({...bundle,approval:{...bundle.approval,kind:"dietitian"}})),false);
});

test("regional catalog rebuilds deterministically and refuses substituted survey records",()=>{
  const {buildRegionalCatalog}=require("../scripts/build-regional-catalog");
  const catalog=require("../backend/diet/seeds/regional-catalog.json");
  const {generationReason}=require("../backend/diet/engine");
  assert.equal(JSON.stringify(buildRegionalCatalog()),JSON.stringify(catalog));
  const foods=compileCatalog(catalog);
  const paneer=foods.find(f=>f.id==="fdc-2053888");
  assert.equal(paneer.provenance.kind,"USDA Branded label");
  assert.equal(paneer.provenance.marketCountry,"United States");
  assert.ok(paneer.sourcePortion.grams>0);
  for(const id of ["fdc-2709631","fdc-2708346","fdc-2705740"]){
    const food=foods.find(f=>f.id===id);
    assert.ok(food.referenceOnly);
    assert.ok(generationReason(food));
  }
  assert.ok(foods.every(f=>f.provenance.recordId));
  assert.equal(catalog.rows.length,359);
});

test("regional general guidance requires exact owner review and never represents dietitian approval",()=>{
  const {prepareRelease,reviewRelease}=require("../scripts/prepare-diet-general-release");
  const {whySnapshot,whyHtml}=require("../backend/diet/evidence");
  const {policyDigest,catalogDigest}=reviewRelease();
  const input={owner:"Owner fixture",date:"2026-12-20",policyDigest,catalogDigest,confirm:true};
  assert.throws(()=>prepareRelease({...input,policyDigest:"wrong"}),/SOURCE_MISMATCH/);
  assert.throws(()=>prepareRelease({...input,confirm:false}),/OWNER_REVIEW_REQUIRED/);
  const bundle=prepareRelease(input);
  assert.equal(bundle.release.enabled,false);
  const why=whySnapshot(bundle.policyBundle.content,{goal:"maintain",workouts:[]},bundle.policyBundle.approval);
  assert.equal(why.approved,false);
  assert.equal(why.generalGuidance,true);
  assert.match(whyHtml({why}),/Owner reviewed/);
  assert.doesNotMatch(whyHtml({why}),/dietitian-approved/);
  assert.equal(require("../backend/diet/release.json").enabled,false);
});

test("regional auto-plan uses sourced plates and retains exact limits, variety and reproducibility",()=>{
  const {previewAssets}=require("../backend/diet/catalog");
  const {screenKeys}=require("../backend/diet/evidence");
  const {deriveIntake}=require("../backend/diet/fastIntake");
  const {rotateReview,validate,proteinGaps,total}=require("../backend/diet/engine");
  const {portionLimitFits}=require("../backend/diet/portionLimits");
  const a=previewAssets({regional:true}),p=a.policy;
  const form={age:30,kg:70,cm:175,sex:"male",goal:"maintain",days:[1,3,5],minutes:45,intensity:"moderate",time:"07:00",trainingExperience:"beginner",screen:Object.fromEntries(screenKeys(p).map(k=>[k,"no"]))};
  const quiz={diet:"vegetarian",meals:3,activity:"seated",foodSource:"home",cuisine:"mixed",budget:"flexible",avoid:[],supplements:[]};
  const i=deriveIntake(form,quiz,p,a.foods);
  const schedule=rotateReview(i,p,a.foods,"2026-12-20");
  assert.equal(schedule.length,28);
  assert.ok(schedule.flat().some(e=>e.id.startsWith("regional-")));
  assert.equal(proteinGaps(schedule,i,p,a.foods).hasGap,false);
  validate(schedule,i,p,a.foods,true);
  assert.deepEqual(schedule,rotateReview(i,p,a.foods,"2026-12-20"));
  assert.ok(schedule.every(day=>day.every(entry=>portionLimitFits([entry],a.foods,p))));
  const fibre=schedule.map(day=>total(day,a.foods)[4]);
  assert.ok(Math.min(...fibre)<40);
  const avoid=deriveIntake(form,{...quiz,avoid:["milk"]},p,a.foods);
  assert.ok(avoid.exclude.includes("fdc-2053888"));
  console.log("Regional beginner profile fibre: "+Math.min(...fibre).toFixed(1)+"–"+Math.max(...fibre).toFixed(1)+" g/day");
});

test("owner-reviewed fixture can generate, review, approve and export sourced regional meals",t=>{
  const {makeTempDb,insertMember}=require("./helpers");
  const {runMigrations}=require("../backend/migrations");
  const {dietService,dietHtml}=require("../backend/diet/service");
  const {screenKeys}=require("../backend/diet/evidence");
  const {prepareRelease,reviewRelease}=require("../scripts/prepare-diet-general-release");
  const {randomUUID}=require("node:crypto");
  const {db,cleanup}=makeTempDb();t.after(cleanup);runMigrations(db);
  const member=insertMember(db);
  const {policyBundle,catalogBundle}=prepareRelease({...reviewRelease(),owner:"Owner test fixture",date:"2026-12-20",confirm:true});
  const policy=policyBundle.content;
  const assets={policy,policyApproval:policyBundle.approval,foods:compileCatalog(catalogBundle.content),catalogVersion:catalogBundle.content.version};
  const actor={role:"owner",session:"regional-fixture"};
  const go=(op,x={},role="owner")=>dietService(db,assets,op,{memberId:member.id,...x},role,"2026-12-20",undefined,{actor});
  const form={age:30,kg:70,cm:175,sex:"male",goal:"maintain",days:[1,3,5],minutes:45,intensity:"moderate",time:"07:00",trainingExperience:"beginner",screen:Object.fromEntries(screenKeys(policy).map(k=>[k,"no"]))};
  const quiz={diet:"vegetarian",meals:3,activity:"seated",foodSource:"home",cuisine:"mixed",budget:"flexible",avoid:[],supplements:[]};
  go("grant",{expectedConsentVersion:0,notice:"diet.v1",confirm:true});
  go("start",{start:"2026-12-20",weeks:4,fast:{form,quiz}});
  go("generate",{revision:1,version:1,confirm:true});
  const draft=go("read",{revision:1});
  assert.ok(draft.calculated.days.some(d=>d.fibreReview));
  assert.ok(draft.calculated.why.generalGuidance);
  assert.ok(Object.values(draft.calculated.recipeComponents).flatMap(r=>r.parts).some(part=>part.sourceId&&part.sourceNote));
  assert.throws(()=>go("export",{revision:1,confirm:true,language:"en"}),/INVALID_STATE/);
  go("review",{revision:1,version:2});
  go("finalize",{revision:1,version:2,confirm:true,requestId:randomUUID()});
  const payload=go("export",{revision:1,confirm:true,language:"en"});
  const html=dietHtml(payload);
  assert.match(html,/Owner reviewed/);
  assert.match(html,/Review fibre/);
  assert.match(html,/Survey whole-wheat roti/);
  assert.doesNotMatch(html,/dietitian-approved/);
  assert.throws(()=>go("export",{revision:1,confirm:true,language:"en"},"staff"),/INVALID_STATE/);
  assert.throws(()=>go("export",{revision:1,confirm:true,language:"hi"}),/TRANSLATION_REVIEW_REQUIRED/);
  go("withdraw",{expectedConsentVersion:1});
  assert.throws(()=>go("export",{revision:1,confirm:true,language:"en"}),/CONSENT_REQUIRED/);
});
