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
const intake={age:30,cm:175,kg:70,sex:"male",goal:"maintain",activity:"seated",workouts:[],diet:"vegetarian",allergies:[],exclude:[],screen:Object.fromEntries(a.policy.flags.map(k=>[k,"no"]))};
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
  assert.equal(assets(true,{SENOVA_DIET_SYNTHETIC:"1"}),null);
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
  assert.equal(hash(s).length,64);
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
