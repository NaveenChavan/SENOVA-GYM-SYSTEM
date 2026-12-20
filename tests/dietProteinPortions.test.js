const test=require("node:test");
const assert=require("node:assert/strict");
const {targets,validate,total}=require("../backend/diet/engine");
const {screenKeys}=require("../backend/diet/evidence");
const active=require("../backend/diet/policy.json");
const {previewAssets}=require("../backend/diet/catalog");

const tierPolicy={...active,proteinExperience:{none:[1.2,1.3,1.3],beginner:[1.3,1.4,1.5],intermediate:[1.5,1.5,1.6],experienced:[1.6,1.6,1.8]},proteinCapGKg:1.8,proteinMealGuide:[0.3,0.4]};
const base={age:30,kg:70,cm:175,sex:"male",goal:"maintain",activity:"seated",workouts:[{day:1,minutes:30,intensity:"moderate"}],diet:"vegan",allergies:[],exclude:[],screen:Object.fromEntries(screenKeys(active).map(k=>[k,"no"])),mealTimes:["08:00","13:00","19:00"]};

test("experience tiers use only the proposed policy, preserve non-training and referral gates, and cap the upper range",()=>{
  const beginner=targets({...base,trainingExperience:"beginner"},tierPolicy);
  const experienced=targets({...base,trainingExperience:"experienced"},tierPolicy);
  assert.equal(beginner.proteinInfo.rate,1.4);
  assert.equal(beginner.proteinInfo.targetG,98);
  assert.equal(experienced.proteinInfo.targetG,112);
  assert.equal(targets({...base,trainingExperience:"experienced",workouts:[]},tierPolicy).proteinInfo.tier,"none");
  assert.equal(targets({...base,trainingExperience:"none"},tierPolicy).proteinInfo.tier,"beginner");
  assert.throws(()=>targets({...base,trainingExperience:"experienced",proteinRate:1.9},tierPolicy),/INVALID_INPUT/);
  assert.ok(targets({...base,trainingExperience:"experienced",proteinRate:1.8},tierPolicy).protein[1]<=126);
  assert.throws(()=>targets({...base,kg:105,trainingExperience:"beginner"},tierPolicy),/REFERRAL_REQUIRED/);
  const adjusted=targets({...base,kg:101,trainingExperience:"beginner"},{...tierPolicy,adjustedWeightEnabled:true});
  assert.ok(adjusted.proteinInfo.weightKg<101);
  assert.throws(()=>targets({...base,trainingExperience:"beginner",screen:{...base.screen,pregnancy_lactation:"yes"}},tierPolicy),/REFERRAL_REQUIRED/);
  assert.equal(targets({...base,trainingExperience:"beginner"},active).proteinInfo,undefined);
});

test("source-specific caps aggregate exact ingredient amounts per meal",()=>{
  const {portionLimitFits}=require("../backend/diet/portionLimits");
  const foods=previewAssets().foods;
  const policy=require("../backend/diet/policy-proposed.json");
  assert.ok(portionLimitFits([{id:"fdc-173424",grams:200}],foods,policy));
  assert.equal(portionLimitFits([{id:"fdc-173424",grams:201}],foods,policy),false);
  assert.equal(portionLimitFits([{id:"fdc-173424",grams:100},{id:"fdc-172186",grams:101}],foods,policy),false);
  assert.ok(portionLimitFits([{id:"fdc-168935",grams:300}],foods,policy));
  assert.equal(portionLimitFits([{id:"fdc-168935",grams:301}],foods,policy),false);
  const bowl=foods.find(f=>f.id==="std-mung-millet");
  assert.ok(portionLimitFits([{id:bowl.id,grams:300}],foods,policy));
  assert.equal(portionLimitFits([{id:bowl.id,grams:650}],foods,policy),false);
  assert.ok(portionLimitFits([{id:bowl.id,grams:650}],foods,active));
});

test("raw lentil prototype has a sourced protein input ceiling and no fabricated cooked yield",()=>{
  const {rawRecipeInputs}=require("../backend/diet/portionLimits");
  const recipes=require("../backend/diet/seeds/proposed-raw-recipes.json");
  const foods=previewAssets().foods;
  const recipe=recipes.recipes[0];
  const result=rawRecipeInputs(recipe,foods);
  assert.equal(result.proteinG,8.365);
  assert.equal(result.generationEligible,false);
  assert.equal(recipe.cookedYieldG,null);
  assert.throws(()=>rawRecipeInputs({...recipe,parts:[{id:"fdc-172421",grams:35}]},foods),/SOURCE_MISMATCH/);
});

test("capped real catalog can return a review alternative with an exact protein gap, never a complete plan",()=>{
  const {deriveIntake}=require("../backend/diet/fastIntake");
  const {rotateReview,proteinGaps}=require("../backend/diet/engine");
  const a=previewAssets({proposed:true}),p=a.policy;
  const form={age:30,kg:70,cm:175,sex:"male",goal:"maintain",days:[1,3,5],minutes:45,intensity:"moderate",time:"07:00",trainingExperience:"experienced",screen:Object.fromEntries(screenKeys(p).map(k=>[k,"no"]))};
  const quiz={diet:"vegan",meals:3,activity:"seated",foodSource:"home",cuisine:"mixed",budget:"flexible",avoid:[],supplements:[]};
  const i=deriveIntake(form,quiz,p,a.foods);
  const schedule=rotateReview(i,p,a.foods,"2026-12-20");
  const gap=proteinGaps(schedule,i,p,a.foods);
  assert.equal(schedule.length,28);
  assert.ok(gap.hasGap);
  assert.ok(gap.days.some(day=>day.slotGrams.some(g=>g>0)));
  validate(schedule,i,p,a.foods,true,{allowProteinGap:true});
  assert.throws(()=>validate(schedule,i,p,a.foods,true),/PLAN_INVALID/);
  assert.deepEqual(rotateReview(i,p,[...a.foods].reverse(),"2026-12-20"),schedule);
});

test("proposed pipeline is demo-only, gap suggestions are category selections and cannot approve or export",t=>{
  const {makeTempDb,insertMember}=require("./helpers");
  const {runMigrations}=require("../backend/migrations");
  const {dietService,dietHtml}=require("../backend/diet/service");
  const {randomUUID}=require("node:crypto");
  const {db,cleanup}=makeTempDb();t.after(cleanup);runMigrations(db);
  const {id}=insertMember(db),a=previewAssets({proposed:true});
  const actor={role:"owner",session:"gap-test"};
  const context={actor,demo:true};
  db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES ('dietProteinStock',?)").run(JSON.stringify(["plant_protein","whey_protein"]));
  const go=(op,x={},ctx=context,assets=a)=>dietService(db,assets,op,{memberId:id,...x},"owner","2026-12-20",undefined,ctx);
  assert.throws(()=>go("workspace",{}, {actor}),/DISABLED/);
  go("grant",{expectedConsentVersion:0,notice:"diet.v1",confirm:true});
  assert.deepEqual(go("workspace").proteinStock,["plant_protein","whey_protein"]);
  const form={age:30,kg:70,cm:175,sex:"male",goal:"maintain",days:[1,3,5],minutes:45,intensity:"moderate",time:"07:00",trainingExperience:"experienced",screen:base.screen};
  const quiz={diet:"vegan",meals:3,activity:"seated",foodSource:"home",cuisine:"mixed",budget:"flexible",avoid:[],supplements:[]};
  go("start",{start:"2026-12-20",weeks:4,fast:{form,quiz}});
  go("generate",{revision:1,version:1,confirm:true});
  const before=go("read",{revision:1});
  assert.ok(before.calculated.proteinGap.hasGap);
  assert.deepEqual(before.calculated.proteinGap.suggestionCategories,["plant_protein"]);
  go("save",{revision:1,version:2,supplementSelections:[{id:"plant_protein"}]});
  const after=go("read",{revision:1});
  assert.deepEqual(after.calculated.proteinGap,before.calculated.proteinGap);
  assert.deepEqual(after.calculated.totals,before.calculated.totals);
  assert.deepEqual(after.calculated.selectedSupplements,[{id:"plant_protein"}]);
  assert.throws(()=>go("finalize",{revision:1,version:3,confirm:true,requestId:randomUUID()}),/INVALID_INPUT/);
  // Simulate a future approved configuration using only this disposable record.
  // The strict review/finalize checks must still prohibit an under-target draft.
  const reviewedAssets={...a,mode:"preview"};
  assert.throws(()=>go("review",{revision:1,version:3},{actor},reviewedAssets),/PROTEIN_GAP/);
  const row=db.prepare("SELECT * FROM diet_plan_revisions WHERE revision=1").get();
  require("../backend/diet/fastIntake").reviewPlan(db,row,actor,new Date().toISOString());
  assert.throws(()=>go("finalize",{revision:1,version:3,confirm:true,requestId:randomUUID()},{actor},reviewedAssets),/PROTEIN_GAP/);
  assert.throws(()=>dietHtml({member:"Test",row,schedule:after.schedule,calculated:after.calculated}),/PROTEIN_GAP/);
  assert.notEqual(require("../backend/diet/catalog").assets(true,{}).policy.version,a.policy.version);
});

test("female fat-loss and beginner/experienced targets pass the same safety and portion gates",()=>{
  const a=previewAssets({proposed:true}),p=a.policy;
  for(const [sex,kg,cm,level,goal] of [["female",61,164,"beginner","fat_loss"],["female",65,170,"experienced","gain"],["male",70,175,"beginner","maintain"]]){
    const i={...base,sex,kg,cm,goal,diet:"vegetarian",trainingExperience:level,workouts:[{day:1,minutes:45,intensity:"moderate"},{day:3,minutes:45,intensity:"moderate"},{day:5,minutes:45,intensity:"moderate"}]};
    const s=require("../backend/diet/engine").rotateReview(i,p,a.foods,"2026-12-20");
    assert.equal(s.length,28);
    validate(s,i,p,a.foods,true,{allowProteinGap:true});
    assert.ok(s.every(day=>total(day,a.foods)[1]<=kg*p.proteinCapGKg));
  }
});

test("proposal retains every active clinical value and fails closed for an invalid tier table",()=>{
  const p=require("../backend/diet/policy-proposed.json");
  for(const [key,value] of Object.entries(active))if(!["version","evidence"].includes(key))assert.deepEqual(p[key],value,key);
  assert.equal(p.status,"pending dietitian approval");
  assert.equal(p.adjustedWeightEnabled,false);
  for(const key of Object.keys(p).filter(k=>k!=="evidence"))assert.ok(p.evidence[key]?.basis,key);
  const invalid={...p,proteinExperience:{...p.proteinExperience,experienced:[1.6,1.7,2]}};
  assert.throws(()=>targets({...base,trainingExperience:"experienced"},invalid),/INVALID_INPUT/);
  assert.notEqual(require("../backend/diet/catalog").assets(true,{}).policy.version,p.version);
});

test("milk volume, yogurt grams, and gym-stock categories use explicit validated units",()=>{
  const {portionLimitFits}=require("../backend/diet/portionLimits");
  const {validProteinStock,compatibleProteinCategories}=require("../backend/diet/supplementSelections");
  const a=previewAssets({proposed:true});
  assert.ok(portionLimitFits([{id:"fdc-172205",grams:311}],a.foods,a.policy));
  assert.equal(portionLimitFits([{id:"fdc-172205",grams:312}],a.foods,a.policy),false);
  assert.ok(portionLimitFits([{id:"fdc-171284",grams:200}],a.foods,a.policy));
  assert.equal(portionLimitFits([{id:"fdc-171284",grams:201}],a.foods,a.policy),false);
  assert.ok(validProteinStock(["whey_protein","plant_protein"]));
  assert.equal(validProteinStock(["whey_protein","whey_protein"]),false);
  assert.equal(validProteinStock(["creatine"]),false);
  assert.deepEqual(compatibleProteinCategories({...base,diet:"vegetarian",exclude:["fdc-172205"]},a.foods),["plant_protein"]);
});
