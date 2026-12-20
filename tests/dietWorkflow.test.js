const test=require("node:test");
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const {makeTempDb,insertMember}=require("./helpers");
const {runMigrations,DEFAULT_MIGRATIONS}=require("../backend/migrations");
const {assets,compileCatalog,approved}=require("../backend/diet/catalog");
const {dietService,dietHtml}=require("../backend/diet/service");
const {rotate,hash,targets,validate}=require("../backend/diet/engine");
const {eraseMember}=require("../backend/memberPrivacy");
const {readMemberExport}=require("../backend/memberExport");
const a=assets(false,{SENOVA_DIET_SYNTHETIC:"1"});
const today="2026-12-17";
const intake={age:30,cm:175,kg:70,sex:"male",goal:"maintain",activity:"seated",workouts:[],diet:"vegetarian",allergies:[],exclude:[],screen:Object.fromEntries(require("../backend/diet/evidence").screenKeys(a.policy).map(k=>[k,"no"]))};
function fixture(t){
  const {db,cleanup}=makeTempDb();t.after(cleanup);db.pragma("foreign_keys=ON");
  runMigrations(db,{migrations:DEFAULT_MIGRATIONS.slice(0,14)});
  assert.throws(()=>runMigrations(db,{snapshot(){throw Error("snapshot failed");}}));
  assert.equal(db.pragma("user_version",{simple:true}),14);
  runMigrations(db);
  const {id}=insertMember(db);
  const go=(op,x={})=>dietService(db,a,op,{memberId:id,...x},"owner",today);
  return {db,id,go};
}
test("approval and catalog provenance gates reject synthetic production data",()=>{
  const production=assets(true,{SENOVA_DIET_SYNTHETIC:"1"});
  assert.ok(production);
  assert.notEqual(production.mode,"test");
  assert.ok(production.foods.every(food=>food.license!=="synthetic"));
  assert.throws(()=>compileCatalog(require("./fixtures/diet/catalog.json")));
  assert.equal(approved({content:{},approval:{approver:"fixture",date:today,hash:"invalid"}},"invalid"),false);
});
test("cooked recipe measures edible portion, oil and cooked yield",()=>{
  const raw=require("./fixtures/diet/catalog.json").rows[0];
  const recipe={...raw,id:"dish",ingredients:[raw.id,...raw.ingredients],yieldG:200,recipe:[{id:raw.id,basis:raw.basis,purchasedG:200,edibleFraction:0.5,retention:[1,1,1,1,1]}]};
  assert.deepEqual(compileCatalog({version:"test",rows:[raw,recipe]},true)[1].per100,raw.per100.map(n=>n/2));
  assert.throws(()=>compileCatalog({version:"test",rows:[raw,{...recipe,yieldG:0}]},true));
});
test("bounded generator and swaps respect exclusions, price uncertainty and stable order",()=>{
  const s=rotate(intake,a.policy,a.foods,today);
  assert.equal(s.length,28);assert.deepEqual(s,rotate(intake,a.policy,[...a.foods].reverse(),today));
  assert.throws(()=>rotate(intake,a.policy,a.foods,today,1),/SEARCH_LIMIT/);
  assert.throws(()=>rotate({...intake,weeklyCap:1},a.policy,a.foods,today),/NO_FIT/);
  assert.throws(()=>validate(s,{...intake,weeklyCap:100000},a.policy,a.foods.map(f=>({...f,paisePer100:null})),true),/PRICE_UNKNOWN/);
  assert.ok(targets({...intake,kg:95},{...a.policy,adjustedWeightEnabled:true}).protein[1]<95*1.4);
  assert.equal(hash(s),"cba00d7db751f41ace1662e6227919417fa447486e85a42cb497d464dfa74e86");
});
for(const erase of [false,true])test("all revision states and receipts purge, erase="+erase,t=>{
  const {db,id,go}=fixture(t);
  const grant={expectedConsentVersion:0,confirm:true,notice:"diet.v1"};
  go("grant",grant);assert.throws(()=>go("grant",grant),/STALE/);
  go("start",{start:today,weeks:1,intake});
  const generated=go("generate",{revision:1,version:1,confirm:true});
  assert.equal(generated.version,2);
  assert.throws(()=>go("save",{revision:1,version:1,schedule:[]}),/STALE/);
  const opts=go("swaps",{revision:1,version:2,day:0,entry:0});
  go("swap",{revision:1,version:2,day:0,entry:0,id:opts[0].id});
  const req={revision:1,version:3,requestId:randomUUID(),confirm:true};
  assert.deepEqual(go("finalize",req),go("finalize",req));
  const doc=go("export",{revision:1,confirm:true});assert.match(dietHtml(doc),/2027-01-13/);
  go("start",{start:today,weeks:1,intake,sourceRevision:1});
  assert.throws(()=>go("finalize",{...req,revision:2,version:1}),/IDEMPOTENCY_CONFLICT/);
  go("finalize",{...req,revision:2,version:1,requestId:randomUUID()});
  go("start",{start:today,weeks:2,intake});go("close",{revision:3,version:1});
  go("start",{start:today,weeks:4,intake});
  const hist=readMemberExport(db,id).diet;
  assert.deepEqual(hist.revisions.map(r=>r.state),["superseded","finalized","abandoned","draft"]);
  go("withdraw",{expectedConsentVersion:1});assert.throws(()=>go("export",{revision:1,confirm:true}),/CONSENT/);
  if(erase) eraseMember(db,id,"owner");else db.prepare("DELETE FROM members WHERE id=?").run(id);
  for(const table of ["diet_plans","diet_plan_revisions","diet_consent_receipts","diet_supplements"])assert.equal(db.prepare("SELECT count(*) FROM "+table).pluck().get(),0);
  assert.deepEqual(db.pragma("foreign_key_check"),[]);
});
test("encrypted verified backup restores diet consent, revision and immutable estimates", t=>{
  const key=require("node:crypto").randomBytes(32);
  const {db,dir,cleanup}=makeTempDb({key});t.after(cleanup);runMigrations(db);
  const member=insertMember(db);
  const call=(op,x)=>dietService(db,a,op,{memberId:member.id,...x},"owner",today);
  call("grant",{expectedConsentVersion:0,confirm:true,notice:"diet.v1"});
  call("start",{start:today,weeks:4,intake});
  call("generate",{revision:1,version:1,confirm:true});
  call("finalize",{revision:1,version:2,confirm:true,requestId:randomUUID()});
  const {createBackupFile,prepareRestore}=require("../backend/backup");
  const {finalizeRestoreCandidate}=require("../backend/restore");
  const file=require("node:path").join(dir,"fixture.senovabackup");
  createBackupFile(db,file,"synthetic-passphrase",dir,key);
  const restoredPath=prepareRestore(file,"synthetic-passphrase",key,dir);
  finalizeRestoreCandidate({liveDb:db,restoredPath,databaseKey:key,actorRole:"owner"});
  const Database=require("better-sqlite3-multiple-ciphers");
  const restored=new Database(restoredPath);
  try {
    restored.key(key);
    assert.deepEqual(readMemberExport(restored,member.id).diet,readMemberExport(db,member.id).diet);
  } finally {
    restored.close();
  }
});
test("manual Owner supplement retains unverified label and is excluded from rotation and swaps",t=>{
  const {go}=fixture(t);go("grant",{expectedConsentVersion:0,notice:"diet.v1",confirm:true});
  const s=go("supplement",{label:"Fixture label",ingredients:["ingredient"],servingG:30,nutrients:[100,20,2,1,0],confirm:true});
  assert.ok(!go("catalog").some(f=>f.id===s.id));
  assert.match(go("catalog",{includeManual:true}).find(f=>f.id===s.id).label,/unverified/);
  go("start",{start:today,weeks:1,intake});
  go("generate",{revision:1,version:1,confirm:true});
  assert.ok(!go("read",{revision:1}).schedule.flat().some(e=>e.id===s.id));
  assert.ok(!go("swaps",{revision:1,version:2,day:0,entry:0}).some(f=>f.id===s.id));
});
test("dated regional prices expire and missing price cannot satisfy a cap",()=>{
  const {regionalFoods}=require("../backend/diet/prices");
  assert.equal(regionalFoods(a.foods,"fixture",today,30)[0].paisePer100,200);
  for(const [region,on] of [["other",today],["fixture","2027-03-02"]]){
    const foods=regionalFoods(a.foods,region,on,30);
    assert.equal(foods[0].paisePer100,null);
    assert.throws(()=>rotate({...intake,weeklyCap:10000},a.policy,foods,on),/NO_FIT/);
  }
});
test("consent-scoped labels, recipe entries, optional tracking and trainer supplement selections",t=>{
  const {db,id,go}=fixture(t);go("grant",{expectedConsentVersion:0,notice:"diet.v1",confirm:true});
  const call=(op,x)=>dietService(db,a,op,{memberId:id,...x},"staff",today);
  const label=call("add-label",{label:"Fixture package",servingG:50,nutrients:[100,5,20,2,1],diet:"vegetarian",ingredients:["fixture"]});
  assert.ok(call("catalog",{includeManual:true}).some(f=>f.id===label.id&&/label entered by staff/.test(f.label)));
  const measurement={label:"Test assembled meal",cookedBy:"Fixture Owner",date:"2026-12-17",method:"Combine measured food",yieldG:100,servingG:100,servingLabel:"bowl",cookMinutes:0,recipe:[{id:"fixture-1",basis:"cooked",purchasedG:100,edibleFraction:1,retention:[1,1,1,1,1]}]};
  const recipe=call("add-recipe",measurement);
  const edit=call("add-recipe",{...measurement,editId:recipe.id,servingG:75});
  const recorded=call("catalog",{includeManual:true});
  assert.equal(recorded.find(f=>f.id===recipe.id).superseded,true);
  assert.equal(recorded.find(f=>f.id===edit.id).servingG,75);
  assert.throws(()=>call("add-recipe",{...measurement,editId:recipe.id}),/INVALID_INPUT/);
  const progress=call("save-progress",{date:today,waist:80,adherence:80,strength:"Fixture effort"});
  assert.equal(progress.records.length,1);
  assert.equal(progress.trend.length,0);
  call("save-progress",{date:"2026-12-10",weight:70});
  const trend=call("save-progress",{date:today,weight:69});
  assert.match(trend.reason,/fell/);
  assert.equal(trend.trend.at(-1).average,69);
  go("start",{start:today,weeks:1,intake});
  call("pick-supplement",{revision:1,name:"creatine",label:"Fixture label",dose:"trainer text"});
  go("generate",{revision:1,version:1,confirm:true});
  go("finalize",{revision:1,version:2,confirm:true,requestId:randomUUID()});
  const html=dietHtml(go("export",{revision:1,confirm:true,language:"hi"}));
  assert.match(html,/trainer text/);assert.match(html,/General diet guidance, not medical advice/);
  assert.match(html,/आहार योजना/);
  assert.equal(readMemberExport(db,id).diet.localEntries.length,4);
  eraseMember(db,id,"owner");
  assert.equal(db.prepare("SELECT count(*) FROM diet_progress").pluck().get(),0);
  assert.equal(db.prepare("SELECT count(*) FROM diet_local_entries").pluck().get(),0);
});

test("migration 016 preserves existing consent on upgrade",t=>{
  const {db,cleanup}=makeTempDb();t.after(cleanup);
  runMigrations(db,{migrations:DEFAULT_MIGRATIONS.slice(0,15)});
  const member=insertMember(db);
  db.prepare("INSERT INTO diet_consent_receipts VALUES (?,1,'diet.v1','granted','fixture','owner')").run(member.id);
  assert.throws(()=>runMigrations(db,{snapshot(){throw Error("snapshot failed");}}));
  assert.equal(db.pragma("user_version",{simple:true}),15);
  runMigrations(db);
  assert.equal(db.pragma("user_version",{simple:true}),17);
  assert.equal(db.prepare("SELECT decision FROM diet_consent_receipts WHERE member_id=?").pluck().get(member.id),"granted");
});
