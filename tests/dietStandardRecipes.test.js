const test=require("node:test");
const assert=require("node:assert/strict");
const {buildStandardRecipes}=require("../scripts/build-standard-recipes");
const {compileCatalog}=require("../backend/diet/catalog");
const {rotate,validate}=require("../backend/diet/engine");
const {screenKeys}=require("../backend/diet/evidence");
const policy=require("../backend/diet/policy.json");
const source=require("../backend/diet/seeds/fdc-indian-seed.json");
const recipes=require("../backend/diet/seeds/standard-recipes.json");
test("standard recipes use only exact ready USDA components, no estimated yields or retention",()=>{
  const result=buildStandardRecipes(source,recipes);
  const foods=compileCatalog(result);
  assert.equal(foods.length,source.rows.length+recipes.recipes.length);
  assert.ok(recipes.recipes.length>=50);
  for(const f of foods.filter(f=>f.source==="SENOVA standard recipe")){
    assert.equal(f.provenance.reviewStatus,"pending");
    assert.equal(f.yieldG,f.recipe.reduce((sum,p)=>sum+p.purchasedG,0));
    assert.ok(f.recipe.every(p=>p.retention.every(n=>n===1)));
    assert.ok(f.standardPortion.approximate);
  }
  const malformed=structuredClone(recipes);malformed.recipes[0].parts[0].id="fdc-172420";
  assert.throws(()=>buildStandardRecipes(source,malformed));
});
test("representative adult profiles generate exact valid diverse plans from real standard dishes",()=>{
  const foods=compileCatalog(buildStandardRecipes(source,recipes)).filter(f=>f.source==="SENOVA standard recipe");
  for(const diet of ["vegan","vegetarian","eggetarian"]){
    const i={age:30,kg:70,cm:175,sex:"male",goal:"maintain",activity:"seated",workouts:[],diet,allergies:[],exclude:[],screen:Object.fromEntries(screenKeys(policy).map(k=>[k,"no"])),mealTimes:["08:00","13:00","19:00"]};
    const plan=rotate(i,policy,foods,"2026-12-19");
    assert.equal(plan.length,28);validate(plan,i,policy,foods,true);
    assert.deepEqual(plan,rotate(i,policy,[...foods].reverse(),"2026-12-19"));
    assert.ok(plan.every((day,d)=>new Set(day.map(e=>e.id)).size===day.length&&day.every(e=>plan.slice(Math.max(0,d-2),d).every(prev=>prev.every(previous=>previous.id!==e.id)))));
  }
});
