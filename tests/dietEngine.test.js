const test = require("node:test");
const assert = require("node:assert/strict");
const {targets, total, compatible, rotate} = require("../backend/diet/engine");
const policy = require("../backend/diet/policy.json");
const intake = {age:30,kg:70,cm:175,sex:"male",goal:"maintain",activity:"seated",workouts:[],diet:"vegetarian",allergies:[],exclude:[],screen:Object.fromEntries(require("../backend/diet/evidence").screenKeys(policy).map(k=>[k,"no"]))};
test("eligibility is fail closed",()=>{
  for(const answer of ["unknown","yes",null]) assert.throws(()=>targets({...intake,screen:{...intake.screen,kidney:answer}},policy));
  assert.throws(()=>targets({...intake,age:18},policy));
  assert.throws(()=>targets({...intake,kg:95},policy));
  assert.ok(targets(intake,policy).kcal>0);
});
test("known exclusions and uncertain allergen status block matching",()=>{
  const food={id:"fixture",diet:"vegetarian",ingredients:["bean"],allergens:{milk:"unknown"}};
  assert.equal(compatible(food,{...intake,allergies:["milk"]}),false);
  assert.equal(compatible(food,{...intake,exclude:["bean"]}),false);
});
test("portion calculation uses catalog numbers",()=>{
  const food={id:"fixture",per100:[100,10,11,4,1],basis:"cooked"};
  assert.deepEqual(total([{id:"fixture",grams:150}],[food]),[150,15,16.5,6,1.5]);
});
test("empty search returns no-fit",()=>assert.throws(()=>rotate(intake,policy,[],"2026-12-17"),/NO_FIT/));
test("rotation explores reviewed portion sizes when standard servings cannot meet targets",()=>{
  const f={id:"fixture",label:"Fixture",ingredients:[],diet:"vegetarian",allergens:{},per100:[260,13,34,8,4],servingG:100,portionsG:[100,250]};
  assert.throws(()=>rotate(intake,policy,[f],"2026-12-17"),/VARIETY_UNAVAILABLE/);
  const out=rotate(intake,policy,[f,{...f,id:"other"},{...f,id:"third"}],"2026-12-17");
  assert.equal(out.length,28);
  assert.ok(out.every(day=>day.every(e=>e.grams===250)));
});
