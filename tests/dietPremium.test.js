const test=require("node:test");
const assert=require("node:assert/strict");
const {rotate,validate,targets,compatible,total}=require("../backend/diet/engine");
const {screenKeys}=require("../backend/diet/evidence");
const p=require("../backend/diet/policy.json");
const profile={age:30,kg:70,cm:175,sex:"male",goal:"maintain",activity:"seated",workouts:[],diet:"vegan",allergies:[],exclude:[],screen:Object.fromEntries(screenKeys(p).map(k=>[k,"no"]))};
function foodsFor(i,n){
  const t=targets(i,p);
  return Array.from({length:8},(_,j)=>({id:"test-"+j,diet:"vegan",ingredients:[],allergens:{},servingG:100,per100:[t.kcal/n,((t.protein[0]+t.protein[1])/2)/n,50/n,t.kcal/9*.30/n,30/n]}));
}
test("one through six slots and distinct daily signatures",()=>{
  for(let n=1;n<=6;n++){
    const i={...profile,mealTimes:Array.from({length:n},(_,j)=>String(8+j).padStart(2,"0")+":00")};
    const f=foodsFor(i,n);
    const plan=rotate(i,p,f,"2026-12-17");
    assert.equal(plan.length,28);
    assert.ok(plan.every(day=>day.length===n));
    assert.equal(new Set(plan.slice(0,7).map(day=>JSON.stringify(day))).size,7);
    assert.deepEqual(plan,rotate(i,p,[...f].reverse(),"2026-12-17"));
    validate(plan,i,p,f,true,"2026-12-17");
  }
});
test("vegan never receives dairy vegetarian items",()=>assert.equal(compatible({id:"milk",diet:"vegetarian",ingredients:[],allergens:{}},profile),false));
test("exact portion sum avoids binary accumulation",()=>assert.equal(total([{id:"x",grams:100},{id:"x",grams:100},{id:"x",grams:100}],[{id:"x",per100:[.1,0,0,0,0]}])[0],.3));
test("500 reproducible synthetic valid profiles satisfy all accepted bounds", {timeout:300000},()=>{
  let seed=125141;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  for(let j=0;j<500;j++){
    // Every test vector is synthetic and constructed around valid target intervals.
    const n=j%6+1;
    let i,t;
    do {
      i={...profile,age:19+Math.floor(random()*40),cm:165+Math.floor(random()*20),kg:55+Math.floor(random()*20),sex:random()<.5?"male":"female",activity:random()<.5?"seated":"mixed",workouts:random()<.5?[{day:1,minutes:30,intensity:"moderate"}]:[],exclude:["excluded"],mealTimes:Array.from({length:n},(_,k)=>String(8+k).padStart(2,"0")+":00")};
      try{t=targets(i,p);}catch{t=null;}
    }while(!t);
    const f=foodsFor(i,n);
    f.push({...f[0],id:"excluded"});
    const plan=rotate(i,p,f,"2026-12-17");
    assert.ok(plan.every(day=>day.length===n&&day.every(e=>e.id!=="excluded")));
    validate(plan,i,p,f,true);
    for(let day=0;day<plan.length;day++){
      const numbers=total(plan[day],f);
      assert.ok(numbers[0]>=t.energy[0]-1e-8&&numbers[0]<=t.energy[1]+1e-8);
      assert.ok(numbers[1]>=t.protein[0]-1e-8&&numbers[1]<=t.protein[1]+1e-8);
      assert.ok(numbers[3]*p.fatKcalPerG+1e-8>=Math.max(numbers[0],t.kcal)*p.fatFloor);
      const signature=items=>items.map(e=>e.id).sort().join("|");
      assert.ok(plan.slice(Math.max(0,day-6),day).every(previous=>signature(previous)!==signature(plan[day])));
    }
    assert.deepEqual(plan,rotate(i,p,[...f].reverse(),"2026-12-17"));
  }
});
test("verified FDC seed uses sourced nutrients and recipe provenance",()=>{
  const {compileCatalog}=require("../backend/diet/catalog");
  const catalog=require("../backend/diet/seeds/fdc-indian-seed.json");
  const food=compileCatalog(catalog);
  assert.equal(food.length,200);
  assert.ok(food.every(f=>f.provenance?.recordId && f.license==="CC0-1.0"));
  assert.ok(food.every(f=>f.label===f.provenance.description&&!f.recipe));
});
test("catalog rejects restricted provenance and rejects additional source families",()=>{
  const {compileCatalog}=require("../backend/diet/catalog");
  const base=require("../backend/diet/seeds/fdc-indian-seed.json").rows[0];
  assert.throws(()=>compileCatalog({version:"fixture",rows:[{...base,source:"IFCT 2017"}]}));
  const row={...base,source:"Fixture licensed source",license:"custom"};
  assert.throws(()=>compileCatalog({version:"fixture",rows:[row]}));
  assert.throws(()=>compileCatalog({version:"fixture",rows:[row],sourceRights:[{source:row.source,sourceVersion:row.sourceVersion,license:"custom",offlineCommercialDistribution:true,permissionReference:"fixture review"}]}));
});
